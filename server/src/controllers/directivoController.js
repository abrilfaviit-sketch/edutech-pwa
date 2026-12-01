const db = require('../db');
const bcrypt = require('bcryptjs');

const formatearCursoCorto = (nombre, division) => {
  if (!nombre) return 'Sin asignar';
  const anioCorto = nombre.replace(/\s*Año/i, '').trim();
  return division ? `${anioCorto} ${division}` : anioCorto;
};

const buscarCursoPorTexto = async (client, textoCurso) => {
  if (!textoCurso) return null;
  const limpio = textoCurso.trim();
  const { rows } = await client.query(
    `SELECT id, nombre, division, anio_numero, modalidad_id
     FROM public.cursos
     WHERE CONCAT(REPLACE(nombre, ' Año', ''), ' ', division) ILIKE $1
        OR CONCAT(nombre, ' ', division) ILIKE $1
        OR CONCAT(nombre, ' - ', division) ILIKE $1
     ORDER BY anio_lectivo DESC
     LIMIT 1`,
    [limpio]
  );
  return rows[0] || null;
};

// Resumen institucional para tarjetas principales
const getResumen = async (req, res) => {
  try {
    const [resAlu, resProf, resAsi] = await Promise.all([
      db.query(`SELECT COUNT(*)::int AS total FROM public.alumnos WHERE estado = 'Activo'`),
      db.query(
        `SELECT COUNT(*)::int AS total
         FROM public.usuarios u
         INNER JOIN public.roles r ON u.rol_id = r.id
         WHERE r.nombre = 'Docente' AND u.estado = 'Activo'`
      ),
      db.query(
        `SELECT
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE estado IN ('Presente', 'Justificado')) AS presentes
         FROM public.asistencias`
      )
    ]);

    const totalAsi = Number(resAsi.rows[0]?.total || 0);
    const presentes = Number(resAsi.rows[0]?.presentes || 0);
    const porcentaje = totalAsi > 0 ? `${Math.round((presentes / totalAsi) * 100)}%` : '100%';

    return res.status(200).json({
      totalAlumnos: resAlu.rows[0]?.total || 0,
      totalProfesores: resProf.rows[0]?.total || 0,
      asistenciaPromedio: porcentaje
    });
  } catch (error) {
    console.error('Error en getResumen directivo:', error.message);
    return res.status(500).json({ error: 'Error al obtener resumen institucional' });
  }
};

// Carga completa del panel directivo
const getDashboardCompleto = async (req, res) => {
  try {
    const [
      resAlumnos,
      resProfesores,
      resPreceptores,
      resDivisiones,
      resMalla,
      resNotas,
      resPlanes,
      resMesas,
      resActas,
      resPadres,
      resAsistenciaGlobal
    ] = await Promise.all([
      db.query(
        `SELECT
           v.alumno_id AS id,
           CONCAT(v.nombre, ' ', v.apellido) AS nombre,
           v.dni,
           v.email,
           v.legajo,
           v.curso_nombre,
           v.division,
           COALESCE(ROUND(AVG(cal.promedio), 2), 0) AS promedio,
           COALESCE(SUM(CASE WHEN asi.estado <> 'Presente' AND asi.justificado = false THEN asi.valor_computo ELSE 0 END), 0) AS "faltasTotales"
         FROM public.v_alumnos_completo v
         LEFT JOIN public.calificaciones cal ON cal.alumno_id = v.alumno_id
         LEFT JOIN public.asistencias asi ON asi.alumno_id = v.alumno_id
         GROUP BY v.alumno_id, v.nombre, v.apellido, v.dni, v.email, v.legajo, v.curso_nombre, v.division
         ORDER BY v.apellido, v.nombre`
      ),

      db.query(
        `SELECT
           u.id,
           CONCAT(u.nombre, ' ', u.apellido) AS nombre,
           u.email,
           (u.estado = 'Activo') AS habilitado,
           COALESCE(pi.area_desempeno, 'General') AS especialidad,
           COALESCE(pi.horario_trabajo, 'A definir') AS horario,
           COALESCE(
             STRING_AGG(DISTINCT CONCAT(REPLACE(c.nombre, ' Año', ''), ' ', c.division), ', '),
             'Sin asignar'
           ) AS "cursoAsignado",
           COALESCE(ap_hoy.estado IN ('Ausente', 'Licencia'), false) AS "ausenteHoy"
         FROM public.usuarios u
         INNER JOIN public.roles r ON u.rol_id = r.id
         LEFT JOIN public.personal_institucional pi ON pi.usuario_id = u.id
         LEFT JOIN public.asignaciones_profesor ap ON ap.usuario_id = u.id
         LEFT JOIN public.cursos c ON c.id = ap.curso_id
         LEFT JOIN public.asistencia_profesores ap_hoy
           ON ap_hoy.docente_id = u.id AND ap_hoy.fecha = CURRENT_DATE
         WHERE r.nombre = 'Docente'
         GROUP BY u.id, u.nombre, u.apellido, u.email, u.estado, pi.area_desempeno, pi.horario_trabajo, ap_hoy.estado
         ORDER BY u.apellido, u.nombre`
      ),

      db.query(
        `SELECT
           u.id,
           CONCAT(u.nombre, ' ', u.apellido) AS nombre,
           u.email,
           COALESCE(pi.area_desempeno, 'Preceptoría') AS area,
           COALESCE(pi.horario_trabajo, 'Turno Escolar') AS horario
         FROM public.usuarios u
         INNER JOIN public.roles r ON u.rol_id = r.id
         LEFT JOIN public.personal_institucional pi ON pi.usuario_id = u.id
         WHERE r.nombre = 'Preceptor' AND u.estado = 'Activo'
         ORDER BY u.apellido, u.nombre`
      ),

      db.query(
        `SELECT
           c.id,
           c.nombre AS curso_nombre,
           c.anio_numero,
           c.division,
           COALESCE(c.especialidad, mod.nombre, 'Técnica') AS especialidad,
           c.turno,
           COALESCE(
             STRING_AGG(DISTINCT CONCAT(u.nombre, ' ', u.apellido), ', '),
             'Por asignar'
           ) AS preceptor
         FROM public.cursos c
         LEFT JOIN public.modalidades mod ON mod.id = c.modalidad_id
         LEFT JOIN public.asignaciones_preceptor ap ON ap.curso_id = c.id AND ap.anio_lectivo = c.anio_lectivo
         LEFT JOIN public.usuarios u ON u.id = ap.usuario_id
         GROUP BY c.id, c.nombre, c.anio_numero, c.division, c.especialidad, mod.nombre, c.turno
         ORDER BY c.anio_numero ASC NULLS LAST, c.division ASC`
      ),

      db.query(
        `SELECT
           mc.id,
           mat.nombre,
           CONCAT(mc.anio_numero, '° ', COALESCE(mod.codigo, '')) AS curso,
           mc.horas_semanales AS "horasSemanales",
           CASE WHEN mat.tipo = 'Teoria' THEN 'Teoría' ELSE 'Taller' END AS modalidad,
           COALESCE(
             (SELECT CONCAT(u.nombre, ' ', u.apellido)
              FROM public.asignaciones_profesor ap
              JOIN public.usuarios u ON u.id = ap.usuario_id
              WHERE ap.materia_id = mat.id
              LIMIT 1),
             'Por asignar'
           ) AS profesor
         FROM public.malla_curricular mc
         INNER JOIN public.materias mat ON mat.id = mc.materia_id
         INNER JOIN public.modalidades mod ON mod.id = mc.modalidad_id
         ORDER BY mc.anio_numero ASC, mat.nombre ASC`
      ),

      db.query(
        `SELECT
           cal.id,
           CONCAT(ua.nombre, ' ', ua.apellido) AS "alumnoNombre",
           m.nombre AS materia,
           cal.promedio AS nota,
           COALESCE(CONCAT(ud.nombre, ' ', ud.apellido), 'Docente') AS profesor
         FROM public.calificaciones cal
         INNER JOIN public.alumnos a ON a.id = cal.alumno_id
         INNER JOIN public.usuarios ua ON ua.id = a.usuario_id
         INNER JOIN public.materias m ON m.id = cal.materia_id
         LEFT JOIN public.usuarios ud ON ud.id = cal.docente_id
         ORDER BY cal.updated_at DESC
         LIMIT 10`
      ),

      db.query(
        `SELECT
           p.id,
           m.nombre AS materia,
           COALESCE(CONCAT(REPLACE(c.nombre, ' Año', ''), ' ', c.division), 'General') AS curso,
           CONCAT('Unidad ', p.unidad_numero) AS periodo,
           CASE
             WHEN p.estado = 'Completada' THEN 'Aprobado'
             WHEN p.estado = 'En Curso' THEN 'En Revisión'
             ELSE p.estado
           END AS estado,
           COALESCE(p.descripcion, p.titulo) AS descripcion,
           COALESCE(CONCAT(u.nombre, ' ', u.apellido), 'Docente') AS "docenteNombre",
           TO_CHAR(p.updated_at, 'DD/MM/YYYY') AS "fechaSubida"
         FROM public.planificaciones p
         INNER JOIN public.materias m ON m.id = p.materia_id
         LEFT JOIN public.cursos c ON c.id = p.curso_id
         LEFT JOIN public.usuarios u ON u.id = p.docente_id
         ORDER BY p.updated_at DESC`
      ),

      db.query(
        `SELECT
           me.id,
           m.nombre AS "materiaNombre",
           COALESCE(me.condiciones_requeridas, 'Regular') AS tipo,
           TO_CHAR(me.fecha_examen, 'YYYY-MM-DD') AS fecha,
           TO_CHAR(me.hora, 'HH24:MI') AS hora,
           COALESCE(me.aula, 'A confirmar') AS aula,
           me.estado AS "estadoInscripcion",
           CASE WHEN me.acta_validada THEN 'Validado' ELSE 'Pendiente' END AS "estadoDocente",
           COALESCE(
             JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', ie.id,
                 'nombre', CONCAT(ua.nombre, ' ', ua.apellido),
                 'dni', ua.dni,
                 'condicion', ie.condicion
               )
             ) FILTER (WHERE ie.id IS NOT NULL),
             '[]'::json
           ) AS inscriptos
         FROM public.mesas_examen me
         INNER JOIN public.materias m ON m.id = me.materia_id
         LEFT JOIN public.inscripciones_examen ie ON ie.mesa_id = me.id
         LEFT JOIN public.alumnos a ON a.id = ie.alumno_id
         LEFT JOIN public.usuarios ua ON ua.id = a.usuario_id
         GROUP BY me.id, m.nombre, me.condiciones_requeridas, me.fecha_examen, me.hora, me.aula, me.estado, me.acta_validada
         ORDER BY me.fecha_examen ASC`
      ),

      db.query(
        `SELECT
           aa.id,
           CONCAT(u.nombre, ' ', u.apellido) AS "alumnoNombre",
           aa.tipo,
           aa.motivo,
           TO_CHAR(aa.fecha, 'DD/MM/YYYY') AS fecha
         FROM public.actas_advertencias aa
         INNER JOIN public.alumnos a ON a.id = aa.alumno_id
         INNER JOIN public.usuarios u ON u.id = a.usuario_id
         ORDER BY aa.created_at DESC`
      ),

      db.query(
        `SELECT
           COUNT(*) FILTER (WHERE ultimo_acceso IS NOT NULL)::int AS consultaron,
           COUNT(*) FILTER (WHERE ultimo_acceso IS NULL)::int AS "sinAcceso"
         FROM public.tutores`
      ),

      db.query(
        `SELECT
           COUNT(*) AS total,
           COUNT(*) FILTER (WHERE estado IN ('Presente', 'Justificado')) AS presentes
         FROM public.asistencias`
      )
    ]);

    const alumnos = resAlumnos.rows.map((a) => ({
      ...a,
      curso: formatearCursoCorto(a.curso_nombre, a.division),
      promedio: Number(a.promedio || 0),
      faltasTotales: Number(a.faltasTotales || 0)
    }));

    const divisiones = resDivisiones.rows.map((d) => ({
      id: d.id,
      nombre: formatearCursoCorto(d.curso_nombre, d.division),
      anio: d.anio_numero ? `${d.anio_numero}°` : d.curso_nombre,
      division: d.division,
      especialidad: d.especialidad,
      turno: d.turno,
      preceptor: d.preceptor
    }));

    const mesasExamen = resMesas.rows.map((m) => ({
      ...m,
      curso: 'Ciclo Lectivo 2026'
    }));

    const totalAsi = Number(resAsistenciaGlobal.rows[0]?.total || 0);
    const presentes = Number(resAsistenciaGlobal.rows[0]?.presentes || 0);

    return res.status(200).json({
      metricas: {
        totalAlumnos: alumnos.length,
        totalProfesores: resProfesores.rows.length,
        asistenciaPromedio: totalAsi > 0 ? `${Math.round((presentes / totalAsi) * 100)}%` : '100%'
      },
      alumnos,
      profesores: resProfesores.rows,
      preceptores: resPreceptores.rows,
      divisiones,
      mallaCurricular: resMalla.rows,
      ultimasNotas: resNotas.rows,
      planificaciones: resPlanes.rows,
      mesasExamen,
      actasAdvertencias: resActas.rows,
      accesoPadres: resPadres.rows[0] || { consultaron: 0, sinAcceso: 0 }
    });
  } catch (error) {
    console.error('Error en getDashboardCompleto directivo:', error.message);
    return res.status(500).json({ error: 'Error al cargar el panel directivo', detalle: error.message });
  }
};

// Matricular alumno y crear usuario si no existe
const matricularAlumno = async (req, res) => {
  const { nombre, dni, email, curso, password } = req.body;

  if (!nombre || !dni || !email || !curso) {
    return res.status(400).json({ error: 'Completá nombre, DNI, email y curso.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const cursoEncontrado = await buscarCursoPorTexto(client, curso);
    if (!cursoEncontrado) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: `No se encontró el curso "${curso}".` });
    }

    const dniLimpio = dni.trim();
    const emailLimpio = email.trim().toLowerCase();
    const partes = nombre.trim().split(/\s+/);
    const nombreSolo = partes[0];
    const apellidoSolo = partes.slice(1).join(' ') || '-';

    let usuarioId;
    const resUser = await client.query(
      'SELECT id FROM public.usuarios WHERE dni = $1 OR email = $2 LIMIT 1',
      [dniLimpio, emailLimpio]
    );

    if (resUser.rows.length > 0) {
      usuarioId = resUser.rows[0].id;
    } else {
      const resRol = await client.query(`SELECT id FROM public.roles WHERE nombre = 'Estudiante' LIMIT 1`);
      const passwordHash = await bcrypt.hash(String(password || dniLimpio), 10);

      const insertUser = await client.query(
        `INSERT INTO public.usuarios (dni, nombre, apellido, email, password_hash, rol_id, estado)
         VALUES ($1, $2, $3, $4, $5, $6, 'Activo')
         RETURNING id`,
        [dniLimpio, nombreSolo, apellidoSolo, emailLimpio, passwordHash, resRol.rows[0].id]
      );
      usuarioId = insertUser.rows[0].id;
    }

    let alumnoId;
    const resAlu = await client.query('SELECT id FROM public.alumnos WHERE usuario_id = $1 LIMIT 1', [usuarioId]);

    if (resAlu.rows.length > 0) {
      alumnoId = resAlu.rows[0].id;
      await client.query('UPDATE public.alumnos SET curso_id = $1 WHERE id = $2', [cursoEncontrado.id, alumnoId]);
    } else {
      const legajo = `AL-2026-${dniLimpio.slice(-4)}-${Math.floor(10 + Math.random() * 89)}`;
      const insertAlu = await client.query(
        `INSERT INTO public.alumnos (usuario_id, legajo, curso_id, estado)
         VALUES ($1, $2, $3, 'Activo')
         RETURNING id`,
        [usuarioId, legajo, cursoEncontrado.id]
      );
      alumnoId = insertAlu.rows[0].id;
    }

    const resDup = await client.query(
      'SELECT id FROM public.cursos_alumnos WHERE curso_id = $1 AND alumno_id = $2 LIMIT 1',
      [cursoEncontrado.id, alumnoId]
    );
    if (resDup.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Alumno ya matriculado al curso.' });
    }

    await client.query(
      `UPDATE public.cursos_alumnos SET estado = 'Baja' WHERE alumno_id = $1 AND anio_lectivo = 2026 AND estado = 'Activa'`,
      [alumnoId]
    );

    await client.query(
      `INSERT INTO public.cursos_alumnos (curso_id, alumno_id, anio_lectivo, estado)
       VALUES ($1, $2, 2026, 'Activa')`,
      [cursoEncontrado.id, alumnoId]
    );

    await client.query('COMMIT');
    return res.status(201).json({ mensaje: 'Alumno matriculado con éxito', alumnoId });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en matricularAlumno:', error.message);
    return res.status(500).json({ error: 'Error al matricular alumno', detalle: error.message });
  } finally {
    client.release();
  }
};

// Registrar acta o advertencia
const registrarActa = async (req, res) => {
  try {
    const { alumnoNombre, tipo, motivo } = req.body;
    if (!alumnoNombre || !motivo) {
      return res.status(400).json({ error: 'Nombre del alumno y motivo son obligatorios.' });
    }

    const resAlu = await db.query(
      `SELECT a.id
       FROM public.alumnos a
       INNER JOIN public.usuarios u ON a.usuario_id = u.id
       WHERE CONCAT(u.nombre, ' ', u.apellido) ILIKE $1 OR u.dni = $1
       LIMIT 1`,
      [`%${alumnoNombre.trim()}%`]
    );

    if (resAlu.rows.length === 0) {
      return res.status(404).json({ error: 'No se encontró ningún alumno con ese nombre o DNI.' });
    }

    const tipoNormalizado = tipo === 'Citacion' ? 'Citación' : (tipo || 'Advertencia');

    const { rows } = await db.query(
      `INSERT INTO public.actas_advertencias (alumno_id, emitido_por, tipo, motivo)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [resAlu.rows[0].id, req.usuario.id, tipoNormalizado, motivo.trim()]
    );

    return res.status(201).json({ mensaje: 'Acta registrada correctamente', data: rows[0] });
  } catch (error) {
    console.error('Error en registrarActa:', error.message);
    return res.status(500).json({ error: 'Error al registrar acta' });
  }
};

// Alta de docente
const crearDocente = async (req, res) => {
  const { nombre, dni, email, especialidad, horario, cursoAsignado, password } = req.body;

  if (!nombre || !email) {
    return res.status(400).json({ error: 'Nombre y email son obligatorios.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const emailLimpio = email.trim().toLowerCase();
    const existe = await client.query('SELECT id FROM public.usuarios WHERE email = $1 LIMIT 1', [emailLimpio]);
    if (existe.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Ya existe un docente registrado con ese email.' });
    }

    const resRol = await client.query(`SELECT id FROM public.roles WHERE nombre = 'Docente' LIMIT 1`);
    const partes = nombre.trim().split(/\s+/);
    const nombreSolo = partes[0];
    const apellidoSolo = partes.slice(1).join(' ') || '-';
    const dniFinal = dni ? dni.trim() : `DOC-${Date.now().toString().slice(-8)}`;
    const passwordHash = await bcrypt.hash(String(password || dniFinal), 10);

    const insertUser = await client.query(
      `INSERT INTO public.usuarios (dni, nombre, apellido, email, password_hash, rol_id, estado)
       VALUES ($1, $2, $3, $4, $5, $6, 'Activo')
       RETURNING id`,
      [dniFinal, nombreSolo, apellidoSolo, emailLimpio, passwordHash, resRol.rows[0].id]
    );
    const usuarioId = insertUser.rows[0].id;

    await client.query(
      `INSERT INTO public.personal_institucional (usuario_id, area_desempeno, horario_trabajo, observaciones)
       VALUES ($1, $2, $3, $4)`,
      [usuarioId, especialidad || 'General', horario || 'Turno Escolar', cursoAsignado ? `Curso asignado: ${cursoAsignado}` : null]
    );

    await client.query('COMMIT');
    return res.status(201).json({ mensaje: 'Docente creado con éxito', id: usuarioId });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en crearDocente:', error.message);
    return res.status(500).json({ error: 'Error al registrar docente', detalle: error.message });
  } finally {
    client.release();
  }
};

// Asistencia diaria de docentes
const toggleAsistenciaDocente = async (req, res) => {
  try {
    const { profesorId, ausenteHoy } = req.body;
    const estado = ausenteHoy ? 'Ausente' : 'Presente';

    await db.query(
      `INSERT INTO public.asistencia_profesores (docente_id, fecha, estado, registrado_por)
       VALUES ($1, CURRENT_DATE, $2, $3)
       ON CONFLICT (docente_id, fecha)
       DO UPDATE SET estado = EXCLUDED.estado, registrado_por = EXCLUDED.registrado_por`,
      [profesorId, estado, req.usuario.id]
    );

    return res.status(200).json({ mensaje: 'Asistencia docente actualizada' });
  } catch (error) {
    console.error('Error en toggleAsistenciaDocente:', error.message);
    return res.status(500).json({ error: 'Error al actualizar asistencia docente' });
  }
};

// Habilitar o deshabilitar docente
const toggleHabilitacionDocente = async (req, res) => {
  try {
    const { profesorId, habilitado } = req.body;
    const estado = habilitado ? 'Activo' : 'Inactivo';

    await db.query('UPDATE public.usuarios SET estado = $1 WHERE id = $2', [estado, profesorId]);
    return res.status(200).json({ mensaje: 'Estado del docente actualizado' });
  } catch (error) {
    console.error('Error en toggleHabilitacionDocente:', error.message);
    return res.status(500).json({ error: 'Error al actualizar estado del docente' });
  }
};

// Cambiar estado de planificación
const actualizarEstadoPlanificacion = async (req, res) => {
  try {
    const { planId, estado } = req.body;
    let estadoBD = estado;
    if (estado === 'Aprobado') estadoBD = 'Completada';
    if (estado === 'En Revisión') estadoBD = 'En Curso';

    await db.query('UPDATE public.planificaciones SET estado = $1 WHERE id = $2', [estadoBD, planId]);
    return res.status(200).json({ mensaje: 'Planificación actualizada' });
  } catch (error) {
    console.error('Error en actualizarEstadoPlanificacion:', error.message);
    return res.status(500).json({ error: 'Error al actualizar planificación' });
  }
};

// Crear división
const crearDivision = async (req, res) => {
  const { anio, division, especialidad, turno, preceptor } = req.body;

  try {
    const anioNum = parseInt(String(anio).replace(/\D/g, ''), 10) || 1;
    const nombreCurso = `${anioNum}° Año`;

    const resCurso = await db.query(
      `INSERT INTO public.cursos (nombre, anio_numero, division, especialidad, turno, anio_lectivo)
       VALUES ($1, $2, $3, $4, $5, 2026)
       RETURNING id`,
      [nombreCurso, anioNum, division.trim(), especialidad || 'Técnica', turno || 'Mañana']
    );

    if (preceptor && preceptor.trim()) {
      const resPrec = await db.query(
        `SELECT u.id
         FROM public.usuarios u
         INNER JOIN public.roles r ON u.rol_id = r.id
         WHERE r.nombre = 'Preceptor'
           AND (CONCAT(u.nombre, ' ', u.apellido) ILIKE $1 OR u.email ILIKE $1)
         LIMIT 1`,
        [`%${preceptor.trim()}%`]
      );
      if (resPrec.rows.length > 0) {
        await db.query(
          `INSERT INTO public.asignaciones_preceptor (usuario_id, curso_id, anio_lectivo)
           VALUES ($1, $2, 2026)
           ON CONFLICT DO NOTHING`,
          [resPrec.rows[0].id, resCurso.rows[0].id]
        );
      }
    }

    return res.status(201).json({ mensaje: 'División creada correctamente', id: resCurso.rows[0].id });
  } catch (error) {
    console.error('Error en crearDivision:', error.message);
    return res.status(500).json({ error: 'Error al crear división', detalle: error.message });
  }
};

// Agregar materia a malla curricular
const agregarMateriaMalla = async (req, res) => {
  const { nombre, curso, horasSemanales, modalidad } = req.body;

  if (!nombre || !curso) {
    return res.status(400).json({ error: 'Nombre de materia y curso son obligatorios.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const tipoBD = modalidad === 'Taller' ? 'Taller' : 'Teoria';
    const horas = parseInt(horasSemanales, 10) || 4;
    const codigo = `${nombre.trim().substring(0, 4).toUpperCase().replace(/[^A-Z]/g, 'M')}_${Date.now().toString().slice(-4)}`;

    const resMat = await client.query(
      `INSERT INTO public.materias (nombre, codigo, tipo, horas_semanales)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [nombre.trim(), codigo, tipoBD, horas]
    );
    const materiaId = resMat.rows[0].id;

    const cursoObj = await buscarCursoPorTexto(client, curso);
    if (cursoObj && cursoObj.modalidad_id) {
      await client.query(
        `INSERT INTO public.malla_curricular (modalidad_id, materia_id, anio_numero, horas_semanales)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [cursoObj.modalidad_id, materiaId, cursoObj.anio_numero || 1, horas]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ mensaje: 'Materia agregada a la malla curricular', id: materiaId });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error en agregarMateriaMalla:', error.message);
    return res.status(500).json({ error: 'Error al agregar materia a la malla' });
  } finally {
    client.release();
  }
};

// Crear mesa de examen
const crearMesaExamen = async (req, res) => {
  try {
    const { materiaNombre, tipo, fecha, hora, aula } = req.body;

    if (!materiaNombre || !fecha) {
      return res.status(400).json({ error: 'Materia y fecha son obligatorios.' });
    }

    const resMat = await db.query(
      'SELECT id FROM public.materias WHERE nombre ILIKE $1 LIMIT 1',
      [`%${materiaNombre.trim()}%`]
    );

    if (resMat.rows.length === 0) {
      return res.status(404).json({ error: `No se encontró la materia "${materiaNombre}".` });
    }

    const horaLimpia = (hora && String(hora).match(/\d{1,2}:\d{2}/)?.[0]) || '08:00';

    const { rows } = await db.query(
      `INSERT INTO public.mesas_examen (materia_id, anio_lectivo, llamado, fecha_examen, hora, aula, condiciones_requeridas, estado)
       VALUES ($1, 2026, $2, $3, $4, $5, $6, 'Abierta')
       RETURNING *`,
      [resMat.rows[0].id, `Llamado ${tipo || 'Regular'}`, fecha, horaLimpia, aula || 'Aula 1', tipo || 'Regular']
    );

    return res.status(201).json({ mensaje: 'Mesa de examen creada con éxito', data: rows[0] });
  } catch (error) {
    console.error('Error en crearMesaExamen:', error.message);
    return res.status(500).json({ error: 'Error al crear mesa de examen', detalle: error.message });
  }
};

module.exports = {
  getResumen,
  getDashboardCompleto,
  matricularAlumno,
  registrarActa,
  crearDocente,
  toggleAsistenciaDocente,
  toggleHabilitacionDocente,
  actualizarEstadoPlanificacion,
  crearDivision,
  agregarMateriaMalla,
  crearMesaExamen
};