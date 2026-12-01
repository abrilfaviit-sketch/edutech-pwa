const db = require('../db');

// Obtiene el registro de public.alumnos y datos del curso a partir del usuario logueado
const obtenerPerfilAlumno = async (usuarioId) => {
  const { rows } = await db.query(
    `SELECT
       a.id AS alumno_id,
       a.usuario_id,
       a.legajo,
       a.curso_id,
       u.dni,
       u.nombre,
       u.apellido,
       u.email,
       c.nombre AS curso_nombre,
       c.division,
       c.especialidad,
       c.turno
     FROM public.alumnos a
     INNER JOIN public.usuarios u ON a.usuario_id = u.id
     LEFT JOIN public.cursos c ON a.curso_id = c.id
     WHERE a.usuario_id = $1
     LIMIT 1`,
    [usuarioId]
  );
  return rows[0] || null;
};

// Obtener lista general de alumnos (para Directivo, Preceptor y Profesor)
const obtenerAlumnos = async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT
         alumno_id AS id,
         usuario_id,
         legajo,
         estado_alumno AS estado,
         dni,
         nombre,
         apellido,
         email,
         telefono,
         curso_id,
         curso_nombre,
         division,
         CONCAT(REPLACE(curso_nombre, ' Año', ''), ' ', division) AS curso,
         especialidad,
         turno,
         anio_lectivo
       FROM public.v_alumnos_completo
       ORDER BY apellido, nombre`
    );
    return res.status(200).json(rows);
  } catch (error) {
    console.error('CRASH EN OBTENER ALUMNOS:', error.message);
    return res.status(500).json({
      exito: false,
      mensaje: 'Error interno del servidor',
      errorDetalle: error.message
    });
  }
};

// Materias del alumno (con horarios y docente)
const getMisMaterias = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil || !perfil.curso_id) return res.status(200).json([]);

    const { rows } = await db.query(
      `SELECT
         m.id,
         m.nombre,
         m.codigo,
         CASE WHEN m.tipo = 'Teoria' THEN 'Teoría' ELSE m.tipo END AS tipo,
         m.horas_semanales AS "horasSemanales",
         CONCAT(c.nombre, ' - ', c.division) AS curso,
         c.turno,
         CONCAT(u.nombre, ' ', u.apellido) AS docente,
         u.email AS "profesorEmail",
         COALESCE(
           ARRAY_AGG(DISTINCT h.dia_semana) FILTER (WHERE h.dia_semana IS NOT NULL),
           '{}'::varchar[]
         ) AS dias,
         COALESCE(
           STRING_AGG(DISTINCT CONCAT(TO_CHAR(h.hora_inicio, 'HH24:MI'), ' - ', TO_CHAR(h.hora_fin, 'HH24:MI')), ' / '),
           'Horario a confirmar'
         ) AS horario,
         COALESCE(MAX(h.aula), 'Aula a confirmar') AS aula
       FROM public.asignaciones_profesor ap
       INNER JOIN public.materias m ON ap.materia_id = m.id
       INNER JOIN public.cursos c ON ap.curso_id = c.id
       INNER JOIN public.usuarios u ON ap.usuario_id = u.id
       LEFT JOIN public.horarios h ON h.curso_id = ap.curso_id AND h.materia_id = ap.materia_id
       WHERE ap.curso_id = $1
       GROUP BY m.id, m.nombre, m.codigo, m.tipo, m.horas_semanales, c.nombre, c.division, c.turno, u.nombre, u.apellido, u.email
       ORDER BY m.nombre`,
      [perfil.curso_id]
    );
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error al obtener materias del alumno:', error.message);
    return res.status(500).json({ error: 'Error al consultar las materias.' });
  }
};

// Asistencias / inasistencias del alumno
const getMisAsistencias = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil) return res.status(200).json([]);

    const { rows } = await db.query(
      `SELECT
         asi.id,
         TO_CHAR(asi.fecha, 'YYYY-MM-DD') AS fecha,
         COALESCE(m.nombre, 'Parte Diario General') AS materia,
         CASE WHEN asi.tipo_espacio = 'Teoria' THEN 'Teoría' ELSE asi.tipo_espacio END AS tipo,
         asi.valor_computo AS valor,
         asi.justificado AS justificada,
         asi.estado,
         asi.observacion
       FROM public.asistencias asi
       LEFT JOIN public.materias m ON asi.materia_id = m.id
       WHERE asi.alumno_id = $1
         AND asi.estado <> 'Presente'
       ORDER BY asi.fecha DESC`,
      [perfil.alumno_id]
    );
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error al consultar asistencias:', error.message);
    return res.status(500).json({ error: 'Error al obtener asistencias.' });
  }
};

// Calificaciones del alumno
const getMisCalificaciones = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil) return res.status(200).json([]);

    const { rows } = await db.query(
      `SELECT
         cal.id,
         m.nombre AS materia,
         CONCAT(u.nombre, ' ', u.apellido) AS profesor,
         CONCAT(cal.trimestre, '° Trimestre') AS trimestre,
         cal.examen1,
         cal.examen2,
         cal.tp,
         cal.promedio,
         ea.condicion AS estado
       FROM public.calificaciones cal
       INNER JOIN public.materias m ON cal.materia_id = m.id
       LEFT JOIN public.usuarios u ON cal.docente_id = u.id
       LEFT JOIN public.estados_academicos ea
         ON ea.alumno_id = cal.alumno_id AND ea.materia_id = cal.materia_id AND ea.anio_lectivo = cal.anio_lectivo
       WHERE cal.alumno_id = $1
       ORDER BY cal.anio_lectivo DESC, cal.trimestre ASC, m.nombre ASC`,
      [perfil.alumno_id]
    );
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error al obtener calificaciones:', error.message);
    return res.status(500).json({ error: 'Error al obtener calificaciones.' });
  }
};

// Tareas del curso del alumno
const getMisTareas = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil || !perfil.curso_id) return res.status(200).json([]);

    const { rows } = await db.query(
      `SELECT
         t.id,
         t.titulo,
         t.descripcion AS consigna,
         m.nombre AS materia,
         TO_CHAR(t.fecha_limite AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS "fechaEntrega",
         t.archivo_adjunto_url AS "urlConsigna",
         CASE
           WHEN et.id IS NULL THEN 'Pendiente'
           WHEN et.estado_entrega = 'A tiempo' THEN 'Entregado a tiempo'
           WHEN et.estado_entrega = 'Fuera de termino' THEN 'Fuera de término'
           ELSE 'Entregado'
         END AS estado,
         et.nota,
         et.devolucion_profesor AS devolucion,
         et.archivo_respuesta_url AS "archivoEntregado"
       FROM public.tareas t
       INNER JOIN public.materias m ON t.materia_id = m.id
       LEFT JOIN public.entregas_tareas et ON et.tarea_id = t.id AND et.alumno_id = $2
       WHERE t.curso_id = $1 OR t.curso_id IS NULL
       ORDER BY t.fecha_limite ASC`,
      [perfil.curso_id, perfil.alumno_id]
    );
    return res.status(200).json(rows);
  } catch (error) {
    console.error('Error al obtener tareas:', error.message);
    return res.status(500).json({ error: 'Error al consultar las tareas.' });
  }
};

// Dashboard completo en una sola petición
const getDashboardCompleto = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil) {
      return res.status(200).json({
        perfil: null,
        materias: [],
        tareas: [],
        calificaciones: [],
        inasistencias: [],
        materialEstudio: [],
        mesasExamen: []
      });
    }

    const [resMat, resTar, resCal, resAsi, resMatEst, resMesas] = await Promise.all([
      perfil.curso_id
        ? db.query(
            `SELECT
               m.id,
               m.nombre,
               m.codigo,
               CASE WHEN m.tipo = 'Teoria' THEN 'Teoría' ELSE m.tipo END AS tipo,
               m.horas_semanales AS "horasSemanales",
               CONCAT(c.nombre, ' - ', c.division) AS curso,
               c.turno,
               CONCAT(u.nombre, ' ', u.apellido) AS docente,
               u.email AS "profesorEmail",
               COALESCE(ARRAY_AGG(DISTINCT h.dia_semana) FILTER (WHERE h.dia_semana IS NOT NULL), '{}'::varchar[]) AS dias,
               COALESCE(STRING_AGG(DISTINCT CONCAT(TO_CHAR(h.hora_inicio, 'HH24:MI'), ' - ', TO_CHAR(h.hora_fin, 'HH24:MI')), ' / '), 'Horario a confirmar') AS horario,
               COALESCE(MAX(h.aula), 'Aula a confirmar') AS aula
             FROM public.asignaciones_profesor ap
             INNER JOIN public.materias m ON ap.materia_id = m.id
             INNER JOIN public.cursos c ON ap.curso_id = c.id
             INNER JOIN public.usuarios u ON ap.usuario_id = u.id
             LEFT JOIN public.horarios h ON h.curso_id = ap.curso_id AND h.materia_id = ap.materia_id
             WHERE ap.curso_id = $1
             GROUP BY m.id, m.nombre, m.codigo, m.tipo, m.horas_semanales, c.nombre, c.division, c.turno, u.nombre, u.apellido, u.email
             ORDER BY m.nombre`,
            [perfil.curso_id]
          )
        : Promise.resolve({ rows: [] }),

      perfil.curso_id
        ? db.query(
            `SELECT
               t.id,
               t.titulo,
               t.descripcion AS consigna,
               m.nombre AS materia,
               TO_CHAR(t.fecha_limite AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD') AS "fechaEntrega",
               t.archivo_adjunto_url AS "urlConsigna",
               CASE
                 WHEN et.id IS NULL THEN 'Pendiente'
                 WHEN et.estado_entrega = 'A tiempo' THEN 'Entregado a tiempo'
                 WHEN et.estado_entrega = 'Fuera de termino' THEN 'Fuera de término'
                 ELSE 'Entregado'
               END AS estado,
               et.nota,
               et.devolucion_profesor AS devolucion,
               et.archivo_respuesta_url AS "archivoEntregado"
             FROM public.tareas t
             INNER JOIN public.materias m ON t.materia_id = m.id
             LEFT JOIN public.entregas_tareas et ON et.tarea_id = t.id AND et.alumno_id = $2
             WHERE t.curso_id = $1 OR t.curso_id IS NULL
             ORDER BY t.fecha_limite ASC`,
            [perfil.curso_id, perfil.alumno_id]
          )
        : Promise.resolve({ rows: [] }),

      db.query(
        `SELECT
           cal.id,
           m.nombre AS materia,
           CONCAT(u.nombre, ' ', u.apellido) AS profesor,
           CONCAT(cal.trimestre, '° Trimestre') AS trimestre,
           cal.examen1,
           cal.examen2,
           cal.tp,
           cal.promedio,
           ea.condicion AS estado
         FROM public.calificaciones cal
         INNER JOIN public.materias m ON cal.materia_id = m.id
         LEFT JOIN public.usuarios u ON cal.docente_id = u.id
         LEFT JOIN public.estados_academicos ea
           ON ea.alumno_id = cal.alumno_id AND ea.materia_id = cal.materia_id AND ea.anio_lectivo = cal.anio_lectivo
         WHERE cal.alumno_id = $1
         ORDER BY cal.anio_lectivo DESC, cal.trimestre ASC, m.nombre ASC`,
        [perfil.alumno_id]
      ),

      db.query(
        `SELECT
           asi.id,
           TO_CHAR(asi.fecha, 'YYYY-MM-DD') AS fecha,
           COALESCE(m.nombre, 'Parte Diario General') AS materia,
           CASE WHEN asi.tipo_espacio = 'Teoria' THEN 'Teoría' ELSE asi.tipo_espacio END AS tipo,
           asi.valor_computo AS valor,
           asi.justificado AS justificada,
           asi.estado,
           asi.observacion
         FROM public.asistencias asi
         LEFT JOIN public.materias m ON asi.materia_id = m.id
         WHERE asi.alumno_id = $1
           AND asi.estado <> 'Presente'
         ORDER BY asi.fecha DESC`,
        [perfil.alumno_id]
      ),

      perfil.curso_id
        ? db.query(
            `SELECT
               me.id,
               me.titulo,
               me.descripcion,
               m.nombre AS materia,
               me.archivo_url AS url
             FROM public.materiales_estudio me
             INNER JOIN public.materias m ON me.materia_id = m.id
             WHERE me.curso_id = $1 OR me.curso_id IS NULL
             ORDER BY me.created_at DESC`,
            [perfil.curso_id]
          )
        : Promise.resolve({ rows: [] }),

      db.query(
        `SELECT
           me.id,
           m.nombre AS "materiaNombre",
           TO_CHAR(me.fecha_examen, 'YYYY-MM-DD') AS fecha,
           TO_CHAR(me.hora, 'HH24:MI') AS hora,
           COALESCE(me.aula, 'A confirmar') AS aula,
           me.estado AS "estadoInscripcion",
           COALESCE(ea.condicion, 'Regular') AS tipo,
           (ie.id IS NOT NULL) AS inscripto,
           (me.estado = 'Abierta') AS habilitado
         FROM public.mesas_examen me
         INNER JOIN public.materias m ON me.materia_id = m.id
         LEFT JOIN public.estados_academicos ea
           ON ea.materia_id = me.materia_id AND ea.alumno_id = $1 AND ea.anio_lectivo = me.anio_lectivo
         LEFT JOIN public.inscripciones_examen ie
           ON ie.mesa_id = me.id AND ie.alumno_id = $1
         ORDER BY me.fecha_examen ASC`,
        [perfil.alumno_id]
      )
    ]);

    return res.status(200).json({
      perfil: {
        alumnoId: perfil.alumno_id,
        dni: perfil.dni,
        nombre: `${perfil.nombre} ${perfil.apellido}`.trim(),
        email: perfil.email,
        legajo: perfil.legajo,
        curso: perfil.curso_nombre ? `${perfil.curso_nombre} - División ${perfil.division}` : 'Sin curso asignado',
        especialidad: perfil.especialidad || 'Ciclo Básico Técnico'
      },
      materias: resMat.rows,
      tareas: resTar.rows,
      calificaciones: resCal.rows,
      inasistencias: resAsi.rows,
      materialEstudio: resMatEst.rows,
      mesasExamen: resMesas.rows
    });
  } catch (error) {
    console.error('Error en getDashboardCompleto:', error.message);
    return res.status(500).json({ error: 'Error al cargar el dashboard del alumno.' });
  }
};

// Entregar una tarea
const entregarTarea = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil) return res.status(404).json({ error: 'Perfil de alumno no encontrado.' });

    const { tareaId, comentario, archivoUrlManual } = req.body;
    const archivo = req.file;

    if (!tareaId || (!archivo && !archivoUrlManual)) {
      return res.status(400).json({ error: 'El ID de la tarea y el archivo son obligatorios.' });
    }

    let archivoUrl = archivoUrlManual || '';

    // Si hay archivo subido con Multer, intenta subirlo a Supabase Storage 
    if (archivo) {
      try {
        const { supabase } = require('../../config/supabase');
        const fileName = `entregas/alumno_${perfil.alumno_id}_tarea_${tareaId}_${Date.now()}_${archivo.originalname}`;
        const { error: uploadError } = await supabase.storage
          .from('archivos')
          .upload(fileName, archivo.buffer, { contentType: archivo.mimetype });

        if (uploadError) throw uploadError;
        const { data: publicUrlData } = supabase.storage.from('archivos').getPublicUrl(fileName);
        archivoUrl = publicUrlData.publicUrl;
      } catch (errStorage) {
        console.warn('No se pudo subir a Supabase Storage, usando nombre de archivo:', errStorage.message);
        archivoUrl = archivo.originalname;
      }
    }

    // Evaluar si la entrega está dentro del plazo 
    const resTarea = await db.query('SELECT fecha_limite FROM public.tareas WHERE id = $1 LIMIT 1', [tareaId]);
    if (resTarea.rows.length === 0) {
      return res.status(404).json({ error: 'La tarea no existe.' });
    }

    const fechaLimite = new Date(resTarea.rows[0].fecha_limite);
    const estadoEntrega = new Date() > fechaLimite ? 'Fuera de termino' : 'A tiempo';

    const { rows } = await db.query(
      `INSERT INTO public.entregas_tareas
         (tarea_id, alumno_id, archivo_respuesta_url, comentario_alumno, estado_entrega, fecha_entrega)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (tarea_id, alumno_id)
       DO UPDATE SET
         archivo_respuesta_url = EXCLUDED.archivo_respuesta_url,
         comentario_alumno = EXCLUDED.comentario_alumno,
         estado_entrega = EXCLUDED.estado_entrega,
         fecha_entrega = now()
       RETURNING *`,
      [tareaId, perfil.alumno_id, archivoUrl, comentario || null, estadoEntrega]
    );

    return res.status(200).json({
      mensaje: 'Tarea entregada con éxito',
      estado: estadoEntrega === 'A tiempo' ? 'Entregado a tiempo' : 'Fuera de término',
      data: rows[0]
    });
  } catch (error) {
    console.error('Error al entregar tarea:', error.message);
    return res.status(500).json({ error: 'Error al registrar la entrega.' });
  }
};

// Inscribirse a mesa de examen
const inscribirMesa = async (req, res) => {
  try {
    const perfil = await obtenerPerfilAlumno(req.usuario.id);
    if (!perfil) return res.status(404).json({ error: 'Alumno no encontrado.' });

    const { mesaId, condicion } = req.body;
    if (!mesaId) return res.status(400).json({ error: 'Falta mesaId.' });

    const resMesa = await db.query('SELECT id, estado FROM public.mesas_examen WHERE id = $1 LIMIT 1', [mesaId]);
    if (resMesa.rows.length === 0) return res.status(404).json({ error: 'Mesa de examen no encontrada.' });
    if (resMesa.rows[0].estado !== 'Abierta') {
      return res.status(400).json({ error: 'La inscripción para esta mesa está cerrada.' });
    }

    const { rows } = await db.query(
      `INSERT INTO public.inscripciones_examen (mesa_id, alumno_id, condicion)
       VALUES ($1, $2, $3)
       ON CONFLICT (mesa_id, alumno_id) DO NOTHING
       RETURNING *`,
      [mesaId, perfil.alumno_id, condicion || 'Regular']
    );

    return res.status(200).json({ mensaje: 'Inscripción registrada', data: rows[0] || null });
  } catch (error) {
    console.error('Error al inscribir en mesa:', error.message);
    return res.status(500).json({ error: 'Error al registrar inscripción.' });
  }
};

// Sincronización offline del alumno 
const sincronizarOffline = async (req, res) => {
  if (req.params.tipo === 'inscripcion-mesa') {
    return inscribirMesa(req, res);
  }
  return res.status(200).json({ mensaje: 'Sincronización procesada' });
};

module.exports = {
  obtenerAlumnos,
  getDashboardCompleto,
  getMisMaterias,
  getMisAsistencias,
  getMisCalificaciones,
  getMisTareas,
  entregarTarea,
  inscribirMesa,
  sincronizarOffline
};