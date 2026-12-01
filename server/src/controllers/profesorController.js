const db = require('../db');

const formatearCursoCorto = (nombre, division) => {
  if (!nombre) return 'Sin asignar';
  const anioCorto = nombre.replace(/\s*Año/i, '').trim();
  return division ? `${anioCorto} ${division}` : anioCorto;
};

const parsearTrimestre = (trimestre) => {
  const num = parseInt(String(trimestre || '1'), 10);
  return [1, 2, 3].includes(num) ? num : 1;
};

const normalizarNota = (valor) => {
  if (valor === '' || valor === null || valor === undefined) return null;
  const num = parseFloat(valor);
  if (Number.isNaN(num) || num < 1 || num > 10) return null;
  return num;
};

const obtenerCursoAsignado = async (usuarioId, materiaId) => {
  const { rows } = await db.query(
    `SELECT curso_id
     FROM public.asignaciones_profesor
     WHERE usuario_id = $1 AND materia_id = $2
     ORDER BY anio_lectivo DESC
     LIMIT 1`,
    [usuarioId, materiaId]
  );
  return rows[0]?.curso_id || null;
};

// Cargar todo el panel del docente
const getDashboardCompleto = async (req, res) => {
  try {
    const profesorId = req.usuario.id;

    const resMaterias = await db.query(
      `SELECT
         m.id,
         m.nombre,
         c.id AS curso_id,
         c.nombre AS curso_nombre,
         c.division,
         c.turno,
         COALESCE(
           ARRAY_AGG(DISTINCT h.dia_semana) FILTER (WHERE h.dia_semana IS NOT NULL),
           '{}'::varchar[]
         ) AS dias,
         COALESCE(
           STRING_AGG(DISTINCT CONCAT(TO_CHAR(h.hora_inicio, 'HH24:MI'), ' - ', TO_CHAR(h.hora_fin, 'HH24:MI')), ' / '),
           'Horario a confirmar'
         ) AS horario
       FROM public.asignaciones_profesor ap
       INNER JOIN public.materias m ON m.id = ap.materia_id
       INNER JOIN public.cursos c ON c.id = ap.curso_id
       LEFT JOIN public.horarios h ON h.curso_id = ap.curso_id AND h.materia_id = ap.materia_id
       WHERE ap.usuario_id = $1
       GROUP BY m.id, m.nombre, c.id, c.nombre, c.division, c.turno
       ORDER BY m.nombre`,
      [profesorId]
    );

    const materiaIds = resMaterias.rows.map((m) => m.id);
    const cursoIds = resMaterias.rows.map((m) => m.curso_id);

    const [resTareas, resPlanificaciones, resAsistencias, resMesas, resAlertasFaltas] = await Promise.all([
      materiaIds.length > 0
        ? db.query(
            `SELECT
               t.id,
               t.materia_id AS "materiaId",
               t.titulo,
               TO_CHAR(t.fecha_limite AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS "fechaEntrega",
               t.descripcion AS consigna,
               t.archivo_adjunto_url AS "archivoNombre",
               COUNT(et.id)::int AS "entregadosCount",
               COUNT(et.id) FILTER (WHERE et.nota IS NOT NULL)::int AS "corregidosCount"
             FROM public.tareas t
             LEFT JOIN public.entregas_tareas et ON et.tarea_id = t.id
             WHERE t.materia_id = ANY($1::bigint[])
             GROUP BY t.id, t.materia_id, t.titulo, t.fecha_limite, t.descripcion, t.archivo_adjunto_url
             ORDER BY t.created_at DESC`,
            [materiaIds]
          )
        : Promise.resolve({ rows: [] }),

      materiaIds.length > 0
        ? db.query(
            `SELECT
               p.id,
               p.materia_id AS "materiaId",
               p.titulo AS periodo,
               p.descripcion,
               COALESCE(p.bibliografia, 'No especificada') AS bibliografia,
               COALESCE(p.archivo_url, 'Documento_Planificacion.pdf') AS "archivoNombre",
               TO_CHAR(p.updated_at, 'DD/MM/YYYY') AS "fechaSubida",
               CASE
                 WHEN p.estado = 'Completada' THEN 'Aprobado'
                 ELSE 'En Revisión'
               END AS estado,
               p.estado AS estado_raw
             FROM public.planificaciones p
             WHERE p.materia_id = ANY($1::bigint[])
               AND (p.docente_id = $2 OR p.docente_id IS NULL)
             ORDER BY p.unidad_numero ASC, p.updated_at DESC`,
            [materiaIds, profesorId]
          )
        : Promise.resolve({ rows: [] }),

      materiaIds.length > 0
        ? db.query(
            `SELECT materia_id, alumno_id, estado
             FROM public.asistencias
             WHERE materia_id = ANY($1::bigint[])
               AND fecha = CURRENT_DATE`,
            [materiaIds]
          )
        : Promise.resolve({ rows: [] }),

      db.query(
        `SELECT
           me.id,
           m.nombre AS "materiaNombre",
           COALESCE(me.condiciones_requeridas, 'Regular') AS tipo,
           TO_CHAR(me.fecha_examen, 'YYYY-MM-DD') AS fecha,
           TO_CHAR(me.hora, 'HH24:MI') AS hora,
           COALESCE(me.aula, 'A confirmar') AS aula,
           me.estado AS "estadoInscripcion",
           me.estado_docente AS "estadoDocente",
           COALESCE(
             JSON_AGG(
               JSON_BUILD_OBJECT(
                 'id', ie.id,
                 'nombre', CONCAT(v.nombre, ' ', v.apellido),
                 'dni', v.dni,
                 'condicion', ie.condicion
               )
             ) FILTER (WHERE ie.id IS NOT NULL),
             '[]'::json
           ) AS inscriptos
         FROM public.mesas_examen me
         INNER JOIN public.materias m ON m.id = me.materia_id
         LEFT JOIN public.inscripciones_examen ie ON ie.mesa_id = me.id
         LEFT JOIN public.v_alumnos_completo v ON v.alumno_id = ie.alumno_id
         WHERE me.materia_id = ANY($1::bigint[])
            OR me.presidente_id = $2
            OR me.vocal1_id = $2
            OR me.vocal2_id = $2
         GROUP BY me.id, m.nombre, me.condiciones_requeridas, me.fecha_examen, me.hora, me.aula, me.estado, me.estado_docente
         ORDER BY me.fecha_examen ASC`,
        [materiaIds.length > 0 ? materiaIds : [0], profesorId]
      ),

      cursoIds.length > 0
        ? db.query(
            `SELECT
               v.alumno_id,
               CONCAT(v.nombre, ' ', v.apellido) AS nombre,
               SUM(asi.valor_computo) AS faltas
             FROM public.asistencias asi
             INNER JOIN public.v_alumnos_completo v ON v.alumno_id = asi.alumno_id
             WHERE v.curso_id = ANY($1::bigint[])
               AND asi.estado <> 'Presente'
               AND asi.justificado = false
             GROUP BY v.alumno_id, v.nombre, v.apellido
             HAVING SUM(asi.valor_computo) >= 12
             ORDER BY faltas DESC
             LIMIT 3`,
            [cursoIds]
          )
        : Promise.resolve({ rows: [] })
    ]);

    const tareasPorMateria = {};
    for (const t of resTareas.rows) {
      if (!tareasPorMateria[t.materiaId]) tareasPorMateria[t.materiaId] = [];
      tareasPorMateria[t.materiaId].push(t);
    }

    const planificacionesPorMateria = {};
    for (const p of resPlanificaciones.rows) {
      if (!planificacionesPorMateria[p.materiaId]) planificacionesPorMateria[p.materiaId] = [];
      planificacionesPorMateria[p.materiaId].push(p);
    }

    const asistenciaPorMateria = {};
    for (const a of resAsistencias.rows) {
      if (!asistenciaPorMateria[a.materia_id]) asistenciaPorMateria[a.materia_id] = {};
      asistenciaPorMateria[a.materia_id][a.alumno_id] = a.estado;
    }

    const materias = resMaterias.rows.map((m) => {
      const planesMat = planificacionesPorMateria[m.id] || [];
      const completadas = planesMat.filter((p) => p.estado_raw === 'Completada').length;
      const total = planesMat.length;
      return {
        id: m.id,
        nombre: m.nombre,
        curso: formatearCursoCorto(m.curso_nombre, m.division),
        turno: m.turno,
        dias: m.dias,
        horario: m.horario,
        unidadesTotales: total,
        unidadesCompletadas: completadas,
        porcentajeProgreso: total > 0 ? Math.round((completadas / total) * 100) : 0
      };
    });

    const mesasExamen = resMesas.rows.map((m) => ({
      ...m,
      curso: 'Ciclo Lectivo 2026'
    }));

    const alertasAcademicas = resAlertasFaltas.rows.map((al) => ({
      id: `alerta-falta-${al.alumno_id}`,
      tipo: 'inasistencia',
      nivel: Number(al.faltas) > 15 ? 'critico' : 'advertencia',
      materia: 'Asistencia',
      fecha: 'Hoy',
      titulo: `Riesgo por inasistencias: ${al.nombre}`,
      descripcion: `Acumula ${al.faltas} faltas injustificadas en el ciclo lectivo.`
    }));

    return res.status(200).json({
      materias,
      tareasPorMateria,
      planificacionesPorMateria,
      asistenciaPorMateria,
      mesasExamen,
      alertasAcademicas
    });
  } catch (error) {
    console.error('Error al cargar dashboard del profesor:', error.message);
    return res.status(500).json({ error: 'Error interno al consultar la base de datos.' });
  }
};

// Registrar asistencia de clase
const registrarAsistencia = async (req, res) => {
  try {
    const { materiaId, alumnoId, estado, fecha } = req.body;

    if (!materiaId || !alumnoId || !estado) {
      return res.status(400).json({ error: 'Faltan parámetros obligatorios.' });
    }

    const fechaRegistro = fecha ? String(fecha).split('T')[0] : new Date().toISOString().split('T')[0];

    const resMat = await db.query('SELECT tipo FROM public.materias WHERE id = $1 LIMIT 1', [materiaId]);
    if (resMat.rows.length === 0) {
      return res.status(404).json({ error: 'Materia no encontrada.' });
    }

    const tipoEspacio = resMat.rows[0].tipo === 'Taller' ? 'Taller' : 'Teoria';
    const cursoId = await obtenerCursoAsignado(req.usuario.id, materiaId);
    const valorComputo = estado === 'Presente' ? 0 : (tipoEspacio === 'Taller' ? 0.5 : 1);

    const { rows } = await db.query(
      `INSERT INTO public.asistencias (
         alumno_id, curso_id, materia_id, fecha, tipo_espacio, estado, valor_computo, justificado, registrado_por
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, false, $8)
       ON CONFLICT (alumno_id, materia_id, fecha)
       WHERE materia_id IS NOT NULL
       DO UPDATE SET
         estado = EXCLUDED.estado,
         valor_computo = EXCLUDED.valor_computo,
         registrado_por = EXCLUDED.registrado_por
       RETURNING *`,
      [alumnoId, cursoId, materiaId, fechaRegistro, tipoEspacio, estado, valorComputo, req.usuario.id]
    );

    return res.status(200).json({ mensaje: 'Asistencia registrada con éxito', data: rows[0] });
  } catch (error) {
    console.error('Error al guardar asistencia:', error.message);
    return res.status(500).json({ error: 'Error al registrar la asistencia.' });
  }
};

// Publicar tarea nueva
const crearTarea = async (req, res) => {
  try {
    const { materiaId, titulo, consigna, fechaEntrega, archivoNombre } = req.body;
    const archivo = req.file;

    if (!materiaId || !titulo || !consigna) {
      return res.status(400).json({ error: 'Título, consigna y materia son obligatorios.' });
    }

    const cursoId = await obtenerCursoAsignado(req.usuario.id, materiaId);
    const fechaLimite = fechaEntrega && fechaEntrega !== 'Sin fecha límite'
      ? new Date(`${fechaEntrega}T23:59:59`).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const adjunto = archivo ? archivo.originalname : (archivoNombre || null);

    const { rows } = await db.query(
      `INSERT INTO public.tareas (materia_id, curso_id, docente_id, titulo, descripcion, fecha_limite, archivo_adjunto_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [materiaId, cursoId, req.usuario.id, titulo.trim(), consigna.trim(), fechaLimite, adjunto]
    );

    return res.status(201).json({ mensaje: 'Tarea publicada correctamente', data: rows[0] });
  } catch (error) {
    console.error('Error al publicar tarea:', error.message);
    return res.status(500).json({ error: 'Error al crear la tarea.' });
  }
};

// Corregir entrega de alumno
const corregirEntrega = async (req, res) => {
  try {
    const { tareaId, alumnoId, nota, devolucion } = req.body;
    const notaValida = normalizarNota(nota);

    if (!tareaId || !alumnoId || notaValida === null) {
      return res.status(400).json({ error: 'Tarea, alumno y nota válida (1 a 10) son obligatorios.' });
    }

    const { rows } = await db.query(
      `INSERT INTO public.entregas_tareas (tarea_id, alumno_id, archivo_respuesta_url, estado_entrega, nota, devolucion_profesor)
       VALUES ($1, $2, 'Entrega presencial', 'A tiempo', $3, $4)
       ON CONFLICT (tarea_id, alumno_id)
       DO UPDATE SET
         nota = EXCLUDED.nota,
         devolucion_profesor = EXCLUDED.devolucion_profesor
       RETURNING *`,
      [tareaId, alumnoId, notaValida, devolucion || null]
    );

    return res.status(200).json({ mensaje: 'Entrega corregida correctamente', data: rows[0] });
  } catch (error) {
    console.error('Error al corregir entrega:', error.message);
    return res.status(500).json({ error: 'Error al guardar corrección.' });
  }
};

// Subir planificación docente
const registrarPlanificacion = async (req, res) => {
  try {
    const profesorId = req.usuario.id;
    const { materiaId, periodo, descripcion, bibliografia, archivoNombre } = req.body;
    const archivo = req.file;

    if (!materiaId || !descripcion) {
      return res.status(400).json({ error: 'Materia y descripción son obligatorios.' });
    }

    const cursoId = await obtenerCursoAsignado(profesorId, materiaId);
    const resNum = await db.query(
      'SELECT COALESCE(MAX(unidad_numero), 0)::int + 1 AS siguiente FROM public.planificaciones WHERE materia_id = $1',
      [materiaId]
    );
    const unidadNumero = resNum.rows[0]?.siguiente || 1;
    const adjunto = archivo ? archivo.originalname : (archivoNombre || 'Documento_Planificacion.pdf');

    const { rows } = await db.query(
      `INSERT INTO public.planificaciones (materia_id, curso_id, docente_id, anio_lectivo, unidad_numero, titulo, descripcion, bibliografia, estado, archivo_url)
       VALUES ($1, $2, $3, 2026, $4, $5, $6, $7, 'En Curso', $8)
       RETURNING *`,
      [materiaId, cursoId, profesorId, unidadNumero, periodo || 'Plan Anual 2026', descripcion.trim(), bibliografia || null, adjunto]
    );

    return res.status(201).json({ mensaje: 'Planificación enviada a revisión', data: rows[0] });
  } catch (error) {
    console.error('Error al registrar planificación:', error.message);
    return res.status(500).json({ error: 'Error al guardar la planificación.' });
  }
};

// Actualizar una nota individual
const actualizarNota = async (req, res) => {
  try {
    const { materiaId, alumnoId, trimestre, campo, valor } = req.body;
    const camposPermitidos = ['examen1', 'examen2', 'tp', 'recuperatorio'];

    if (!materiaId || !alumnoId || !camposPermitidos.includes(campo)) {
      return res.status(400).json({ error: 'Datos inválidos para guardar la nota.' });
    }

    const notaValida = normalizarNota(valor);
    if (notaValida === null) {
      return res.status(400).json({ error: 'La nota debe estar entre 1 y 10.' });
    }

    const trimNum = parsearTrimestre(trimestre);
    const cursoId = await obtenerCursoAsignado(req.usuario.id, materiaId);

    const resActual = await db.query(
      `SELECT examen1, examen2, tp
       FROM public.calificaciones
       WHERE alumno_id = $1 AND materia_id = $2 AND anio_lectivo = 2026 AND trimestre = $3
       LIMIT 1`,
      [alumnoId, materiaId, trimNum]
    );

    const fila = {
      examen1: resActual.rows[0]?.examen1 ?? null,
      examen2: resActual.rows[0]?.examen2 ?? null,
      tp: resActual.rows[0]?.tp ?? null,
      [campo]: notaValida
    };

    const notasCargadas = [fila.examen1, fila.examen2, fila.tp].filter((n) => n !== null).map(Number);
    const promedio = notasCargadas.length > 0
      ? Number((notasCargadas.reduce((a, b) => a + b, 0) / notasCargadas.length).toFixed(2))
      : null;

    const { rows } = await db.query(
      `INSERT INTO public.calificaciones (alumno_id, materia_id, curso_id, docente_id, anio_lectivo, trimestre, ${campo}, promedio)
       VALUES ($1, $2, $3, $4, 2026, $5, $6, $7)
       ON CONFLICT (alumno_id, materia_id, anio_lectivo, trimestre)
       DO UPDATE SET
         ${campo} = EXCLUDED.${campo},
         promedio = EXCLUDED.promedio,
         docente_id = EXCLUDED.docente_id
       RETURNING *`,
      [alumnoId, materiaId, cursoId, req.usuario.id, trimNum, notaValida, promedio]
    );

    return res.status(200).json({ mensaje: 'Calificación actualizada con éxito', data: rows[0] });
  } catch (error) {
    console.error('Error al actualizar nota:', error.message);
    return res.status(500).json({ error: 'Error al actualizar la nota.' });
  }
};

// Guardar planilla completa de calificaciones
const guardarPlanillaNotas = async (req, res) => {
  const { materiaId, trimestre, alumnos } = req.body;

  if (!materiaId || !Array.isArray(alumnos)) {
    return res.status(400).json({ error: 'Datos de planilla incompletos.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const trimNum = parsearTrimestre(trimestre);
    const cursoId = await obtenerCursoAsignado(req.usuario.id, materiaId);

    for (const a of alumnos) {
      const e1 = normalizarNota(a.examen1);
      const e2 = normalizarNota(a.examen2);
      const tp = normalizarNota(a.tp);
      const prom = normalizarNota(a.promedio);

      if (e1 === null && e2 === null && tp === null && prom === null) continue;

      await client.query(
        `INSERT INTO public.calificaciones (alumno_id, materia_id, curso_id, docente_id, anio_lectivo, trimestre, examen1, examen2, tp, promedio)
         VALUES ($1, $2, $3, $4, 2026, $5, $6, $7, $8, $9)
         ON CONFLICT (alumno_id, materia_id, anio_lectivo, trimestre)
         DO UPDATE SET
           examen1 = EXCLUDED.examen1,
           examen2 = EXCLUDED.examen2,
           tp = EXCLUDED.tp,
           promedio = EXCLUDED.promedio,
           docente_id = EXCLUDED.docente_id`,
        [a.alumnoId, materiaId, cursoId, req.usuario.id, trimNum, e1, e2, tp, prom]
      );
    }

    await client.query('COMMIT');
    return res.status(200).json({ mensaje: 'Planilla de notas guardada correctamente' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al guardar planilla de notas:', error.message);
    return res.status(500).json({ error: 'Error al guardar planilla de notas.' });
  } finally {
    client.release();
  }
};

// Confirmar o rechazar convocatoria a mesa de examen
const cambiarEstadoMesaDocente = async (req, res) => {
  try {
    const { mesaId, nuevoEstado } = req.body;
    if (!mesaId || !['Pendiente', 'Aceptada', 'Rechazada'].includes(nuevoEstado)) {
      return res.status(400).json({ error: 'Estado de mesa inválido.' });
    }

    await db.query(
      'UPDATE public.mesas_examen SET estado_docente = $1 WHERE id = $2',
      [nuevoEstado, mesaId]
    );

    return res.status(200).json({ mensaje: 'Estado docente actualizado' });
  } catch (error) {
    console.error('Error al actualizar estado de mesa:', error.message);
    return res.status(500).json({ error: 'Error al actualizar mesa de examen.' });
  }
};

// Publicar aviso para alumnos del curso
const publicarAviso = async (req, res) => {
  try {
    const { materiaId, titulo, mensaje } = req.body;
    if (!titulo || !mensaje) {
      return res.status(400).json({ error: 'Título y mensaje son obligatorios.' });
    }

    let queryAlumnos;
    let params = [];

    if (materiaId) {
      queryAlumnos = `
        SELECT DISTINCT a.usuario_id
        FROM public.alumnos a
        INNER JOIN public.asignaciones_profesor ap ON ap.curso_id = a.curso_id
        WHERE ap.materia_id = $1 AND ap.usuario_id = $2
      `;
      params = [materiaId, req.usuario.id];
    } else {
      queryAlumnos = `
        SELECT DISTINCT a.usuario_id
        FROM public.alumnos a
        INNER JOIN public.asignaciones_profesor ap ON ap.curso_id = a.curso_id
        WHERE ap.usuario_id = $1
      `;
      params = [req.usuario.id];
    }

    const resAlu = await db.query(queryAlumnos, params);
    for (const fila of resAlu.rows) {
      await db.query(
        `INSERT INTO public.notificaciones (usuario_id, titulo, mensaje, tipo)
         VALUES ($1, $2, $3, 'General')`,
        [fila.usuario_id, titulo.trim(), mensaje.trim()]
      );
    }

    return res.status(201).json({ mensaje: 'Aviso publicado correctamente' });
  } catch (error) {
    console.error('Error al publicar aviso:', error.message);
    return res.status(500).json({ error: 'Error al publicar aviso.' });
  }
};

// Sincronización offline del docente
const sincronizarOffline = async (req, res) => {
  const { tipo } = req.params;
  if (tipo === 'asistencia') return registrarAsistencia(req, res);
  if (tipo === 'tarea') return crearTarea(req, res);
  if (tipo === 'correccion-tarea') return corregirEntrega(req, res);
  if (tipo === 'planificacion') return registrarPlanificacion(req, res);
  if (tipo === 'nota') return actualizarNota(req, res);
  if (tipo === 'planilla-notas') return guardarPlanillaNotas(req, res);
  if (tipo === 'mesa-estado') return cambiarEstadoMesaDocente(req, res);
  if (tipo === 'aviso') return publicarAviso(req, res);
  return res.status(200).json({ mensaje: 'Sincronización procesada' });
};

module.exports = {
  getDashboardCompleto,
  registrarAsistencia,
  crearTarea,
  corregirEntrega,
  registrarPlanificacion,
  actualizarNota,
  guardarPlanillaNotas,
  cambiarEstadoMesaDocente,
  publicarAviso,
  sincronizarOffline
};