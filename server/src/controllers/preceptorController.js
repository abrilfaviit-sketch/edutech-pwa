const db = require('../db');

const formatearCursoCorto = (nombre, division) => {
  if (!nombre) return '';
  const anioCorto = nombre.replace(/\s*Año/i, '').trim();
  return division ? `${anioCorto} ${division}` : anioCorto;
};

const buscarCursoPorTexto = async (client, textoCurso) => {
  if (!textoCurso) return null;
  const { rows } = await client.query(
    `SELECT id, nombre, division
     FROM public.cursos
     WHERE CONCAT(REPLACE(nombre, ' Año', ''), ' ', division) ILIKE $1
        OR CONCAT(nombre, ' ', division) ILIKE $1
     ORDER BY anio_lectivo DESC
     LIMIT 1`,
    [textoCurso.trim()]
  );
  return rows[0] || null;
};

// Cursos totales y divisiones asignadas al preceptor
const getCursos = async (req, res) => {
  try {
    const [resTodos, resMios] = await Promise.all([
      db.query(
        `SELECT nombre, division
         FROM public.cursos
         ORDER BY anio_numero ASC NULLS LAST, division ASC`
      ),
      db.query(
        `SELECT c.nombre, c.division
         FROM public.asignaciones_preceptor ap
         INNER JOIN public.cursos c ON c.id = ap.curso_id
         WHERE ap.usuario_id = $1
         ORDER BY c.anio_numero ASC NULLS LAST, c.division ASC`,
        [req.usuario.id]
      )
    ]);

    const todosLosCursos = resTodos.rows.map((c) => formatearCursoCorto(c.nombre, c.division));
    const misCursos = resMios.rows.map((c) => formatearCursoCorto(c.nombre, c.division));

    return res.status(200).json({ todosLosCursos, misCursos });
  } catch (error) {
    console.error('Error al obtener cursos:', error.message);
    return res.status(500).json({ error: 'Error al obtener la lista de cursos' });
  }
};

// Listado de alumnos con su curso, turno, estado de hoy y faltas acumuladas
const getAlumnos = async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT
         v.alumno_id AS id,
         CONCAT(v.nombre, ' ', v.apellido) AS nombre,
         v.dni,
         v.curso_nombre,
         v.division,
         v.turno,
         COALESCE(
           (SELECT CASE WHEN asi_hoy.estado = 'Llegada Tarde' THEN 'Tardanza' ELSE asi_hoy.estado END
            FROM public.asistencias asi_hoy
            WHERE asi_hoy.alumno_id = v.alumno_id
              AND asi_hoy.fecha = CURRENT_DATE
              AND asi_hoy.materia_id IS NULL
            LIMIT 1),
           'Presente'
         ) AS estado,
         COALESCE(
           SUM(CASE WHEN asi.estado <> 'Presente' AND asi.justificado = false THEN asi.valor_computo ELSE 0 END),
           0
         ) AS inasistencias
       FROM public.v_alumnos_completo v
       LEFT JOIN public.asistencias asi ON asi.alumno_id = v.alumno_id
       GROUP BY v.alumno_id, v.nombre, v.apellido, v.dni, v.curso_nombre, v.division, v.turno
       ORDER BY v.apellido, v.nombre`
    );

    const formateado = rows.map((a) => ({
      id: a.id,
      nombre: a.nombre,
      dni: a.dni,
      curso: formatearCursoCorto(a.curso_nombre, a.division),
      turno: a.turno || 'Mañana',
      estado: a.estado,
      inasistencias: Number(a.inasistencias || 0)
    }));

    return res.status(200).json(formateado);
  } catch (error) {
    console.error('Error al consultar alumnos:', error.message);
    return res.status(500).json({ error: 'Error al obtener los alumnos' });
  }
};

// Guardar parte diario de asistencia
const registrarAsistencia = async (req, res) => {
  const { fecha, curso, espacio, asistencias } = req.body;

  if (!fecha || !curso || !Array.isArray(asistencias)) {
    return res.status(400).json({ error: 'Datos de asistencia incompletos.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const cursoObj = await buscarCursoPorTexto(client, curso);
    if (!cursoObj) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: `No se encontró el curso "${curso}".` });
    }

    const tipoEspacio = espacio === 'Taller' ? 'Taller' : 'Teoria';

    for (const item of asistencias) {
      const estadoBD = item.estado === 'Tardanza' || item.estado === 'Tarde' ? 'Llegada Tarde' : (item.estado || 'Presente');
      let valor = Number(item.valor);
      if (Number.isNaN(valor)) {
        if (estadoBD === 'Presente') valor = 0;
        else if (tipoEspacio === 'Taller' || estadoBD === 'Llegada Tarde') valor = 0.5;
        else valor = 1;
      }

      await client.query(
        `INSERT INTO public.asistencias (
           alumno_id, curso_id, materia_id, fecha, tipo_espacio, estado, valor_computo, justificado, registrado_por
         )
         VALUES ($1, $2, NULL, $3, $4, $5, $6, false, $7)
         ON CONFLICT (alumno_id, curso_id, fecha, tipo_espacio)
         WHERE materia_id IS NULL AND curso_id IS NOT NULL
         DO UPDATE SET
           estado = EXCLUDED.estado,
           valor_computo = EXCLUDED.valor_computo,
           registrado_por = EXCLUDED.registrado_por`,
        [item.alumno_id, cursoObj.id, fecha, tipoEspacio, estadoBD, valor, req.usuario.id]
      );
    }

    await client.query('COMMIT');
    return res.status(200).json({ message: 'Asistencia guardada correctamente' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al guardar asistencia:', error.message);
    return res.status(500).json({ error: 'Error interno al registrar la asistencia' });
  } finally {
    client.release();
  }
};

// Historial de sanciones / actas
const getSanciones = async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT
         aa.id,
         aa.alumno_id,
         CONCAT(v.nombre, ' ', v.apellido) AS alumno_nombre,
         v.curso_nombre,
         v.division,
         v.turno,
         aa.tipo,
         aa.motivo,
         TO_CHAR(aa.fecha, 'YYYY-MM-DD') AS fecha
       FROM public.actas_advertencias aa
       INNER JOIN public.v_alumnos_completo v ON v.alumno_id = aa.alumno_id
       ORDER BY aa.fecha DESC, aa.id DESC`
    );

    const formateado = rows.map((s) => ({
      id: s.id,
      alumno_id: s.alumno_id,
      alumno_nombre: s.alumno_nombre,
      curso: formatearCursoCorto(s.curso_nombre, s.division),
      turno: s.turno || '-',
      tipo: s.tipo,
      motivo: s.motivo,
      fecha: s.fecha
    }));

    return res.status(200).json(formateado);
  } catch (error) {
    console.error('Error al obtener sanciones:', error.message);
    return res.status(500).json({ error: 'Error al consultar historial de sanciones' });
  }
};

// Registrar nueva sanción
const registrarSancion = async (req, res) => {
  const { alumno_id, tipo, motivo, fecha } = req.body;

  if (!alumno_id || !tipo || !motivo) {
    return res.status(400).json({ error: 'Faltan campos obligatorios.' });
  }

  try {
    const { rows } = await db.query(
      `INSERT INTO public.actas_advertencias (alumno_id, emitido_por, fecha, tipo, motivo)
       VALUES ($1, $2, COALESCE($3::date, CURRENT_DATE), $4, $5)
       RETURNING id, alumno_id, tipo, motivo, TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha`,
      [alumno_id, req.usuario.id, fecha || null, tipo, motivo.trim()]
    );

    const resAlu = await db.query(
      `SELECT CONCAT(nombre, ' ', apellido) AS nombre, curso_nombre, division, turno
       FROM public.v_alumnos_completo
       WHERE alumno_id = $1
       LIMIT 1`,
      [alumno_id]
    );

    const alu = resAlu.rows[0] || {};
    return res.status(201).json({
      ...rows[0],
      alumno_nombre: alu.nombre || 'Estudiante',
      curso: formatearCursoCorto(alu.curso_nombre, alu.division),
      turno: alu.turno || '-'
    });
  } catch (error) {
    console.error('Error al crear sanción:', error.message);
    return res.status(500).json({ error: 'Error al registrar la sanción' });
  }
};

// Justificar una inasistencia existente
const justificarFalta = async (req, res) => {
  const { inasistenciaId, observacion, certificadoNombre } = req.body;

  if (!inasistenciaId || !observacion) {
    return res.status(400).json({ error: 'Falta inasistenciaId u observación.' });
  }

  try {
    const { rows } = await db.query(
      `UPDATE public.asistencias
       SET justificado = true,
           estado = 'Justificado',
           observacion = $1,
           certificado_url = COALESCE($2, certificado_url)
       WHERE id = $3
       RETURNING *`,
      [observacion.trim(), certificadoNombre || null, inasistenciaId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Registro de asistencia no encontrado.' });
    }

    return res.status(200).json({ mensaje: 'Inasistencia justificada correctamente', data: rows[0] });
  } catch (error) {
    console.error('Error al justificar falta:', error.message);
    return res.status(500).json({ error: 'Error al justificar inasistencia' });
  }
};

// Datos adicionales del panel (justificaciones, notas, mesas, cronograma)
const getDashboardCompleto = async (req, res) => {
  try {
    const [resInasistencias, resNotas, resMesas, resCronograma] = await Promise.all([
      db.query(
        `SELECT
           asi.id,
           asi.alumno_id AS "alumnoId",
           CONCAT(v.nombre, ' ', v.apellido) AS "alumnoNombre",
           v.dni,
           TO_CHAR(asi.fecha, 'YYYY-MM-DD') AS fecha,
           CASE WHEN asi.tipo_espacio = 'Teoria' THEN 'Teoría' ELSE asi.tipo_espacio END AS espacio,
           asi.valor_computo AS valor,
           asi.justificado AS justificada,
           asi.observacion
         FROM public.asistencias asi
         INNER JOIN public.v_alumnos_completo v ON v.alumno_id = asi.alumno_id
         WHERE asi.estado <> 'Presente'
         ORDER BY asi.fecha DESC, asi.id DESC`
      ),

      db.query(
        `SELECT
           cal.id,
           CONCAT(v.nombre, ' ', v.apellido) AS "alumnoNombre",
           m.nombre AS materia,
           v.curso_nombre,
           v.division,
           cal.promedio
         FROM public.calificaciones cal
         INNER JOIN public.v_alumnos_completo v ON v.alumno_id = cal.alumno_id
         INNER JOIN public.materias m ON m.id = cal.materia_id
         ORDER BY cal.updated_at DESC`
      ),

      db.query(
        `SELECT
           me.id,
           m.nombre AS "materiaNombre",
           COALESCE(me.condiciones_requeridas, 'Regular') AS tipo,
           TO_CHAR(me.fecha_examen, 'YYYY-MM-DD') AS fecha,
           TO_CHAR(me.hora, 'HH24:MI') AS hora,
           COALESCE(me.aula, 'A confirmar') AS aula,
           CASE WHEN me.acta_validada THEN 'Validado' ELSE 'Confirmado' END AS "estadoDocente",
           COALESCE(
             JSON_AGG(
               JSON_BUILD_OBJECT('id', ie.id, 'nombre', CONCAT(v.nombre, ' ', v.apellido))
             ) FILTER (WHERE ie.id IS NOT NULL),
             '[]'::json
           ) AS inscriptos
         FROM public.mesas_examen me
         INNER JOIN public.materias m ON m.id = me.materia_id
         LEFT JOIN public.inscripciones_examen ie ON ie.mesa_id = me.id
         LEFT JOIN public.v_alumnos_completo v ON v.alumno_id = ie.alumno_id
         GROUP BY me.id, m.nombre, me.condiciones_requeridas, me.fecha_examen, me.hora, me.aula, me.acta_validada
         ORDER BY me.fecha_examen ASC`
      ),

      db.query(
        `SELECT
           h.id,
           h.dia_semana AS dia,
           c.nombre AS curso_nombre,
           c.division,
           CONCAT(m.nombre, COALESCE(' (' || h.aula || ')', '')) AS actividad,
           CONCAT(TO_CHAR(h.hora_inicio, 'HH24:MI'), ' - ', TO_CHAR(h.hora_fin, 'HH24:MI')) AS horario
         FROM public.horarios h
         INNER JOIN public.cursos c ON c.id = h.curso_id
         INNER JOIN public.materias m ON m.id = h.materia_id
         ORDER BY h.hora_inicio ASC`
      )
    ]);

    const notasAlumnos = resNotas.rows.map((n) => ({
      id: n.id,
      alumnoNombre: n.alumnoNombre,
      materia: n.materia,
      curso: formatearCursoCorto(n.curso_nombre, n.division),
      promedio: n.promedio
    }));

    const mesasExamen = resMesas.rows.map((m) => ({
      ...m,
      curso: 'Ciclo Lectivo 2026'
    }));

    const cronograma = resCronograma.rows.map((c) => ({
      id: c.id,
      dia: c.dia,
      division: formatearCursoCorto(c.curso_nombre, c.division),
      actividad: c.actividad,
      horario: c.horario
    }));

    return res.status(200).json({
      historialInasistencias: resInasistencias.rows,
      notasAlumnos,
      mesasExamen,
      cronograma
    });
  } catch (error) {
    console.error('Error en getDashboardCompleto preceptor:', error.message);
    return res.status(500).json({ error: 'Error al cargar datos del panel' });
  }
};

const sincronizarOffline = async (req, res) => {
  if (req.params.tipo === 'asistencia') return registrarAsistencia(req, res);
  if (req.params.tipo === 'sancion') return registrarSancion(req, res);
  if (req.params.tipo === 'justificacion') return justificarFalta(req, res);
  return res.status(200).json({ mensaje: 'Sincronización procesada' });
};

module.exports = {
  getCursos,
  getAlumnos,
  registrarAsistencia,
  getSanciones,
  registrarSancion,
  justificarFalta,
  getDashboardCompleto,
  sincronizarOffline
};