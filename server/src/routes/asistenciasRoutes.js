const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware.js');
const db = require('../db');

router.get('/', authMiddleware, (req, res) => {
  res.json({ exito: true, mensaje: 'Ruta de asistencias activa' });
});

router.post('/sincronizar', authMiddleware, async (req, res) => {
  const datos = req.body;
  if (!Array.isArray(datos) || datos.length === 0) {
    return res.status(400).json({ error: 'No se recibieron datos para sincronizar.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    for (const item of datos) {
      const estadoBD = item.estado === 'Tardanza' ? 'Llegada Tarde' : item.estado;
      const tipoEspacio = item.tipo_espacio === 'Taller' ? 'Taller' : 'Teoria';
      const valor = item.valor_computo ?? (estadoBD === 'Presente' ? 0 : (tipoEspacio === 'Taller' ? 0.5 : 1));

      if (item.materia_id) {
        await client.query(
          `INSERT INTO public.asistencias (alumno_id, curso_id, materia_id, fecha, tipo_espacio, estado, valor_computo, registrado_por, sync_uuid)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (alumno_id, materia_id, fecha) WHERE materia_id IS NOT NULL
           DO UPDATE SET estado = EXCLUDED.estado, valor_computo = EXCLUDED.valor_computo`,
          [item.alumno_id, item.curso_id || null, item.materia_id, item.fecha, tipoEspacio, estadoBD, valor, req.usuario.id, item.sync_uuid || null]
        );
      } else {
        await client.query(
          `INSERT INTO public.asistencias (alumno_id, curso_id, materia_id, fecha, tipo_espacio, estado, valor_computo, registrado_por, sync_uuid)
           VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (alumno_id, curso_id, fecha, tipo_espacio) WHERE materia_id IS NULL AND curso_id IS NOT NULL
           DO UPDATE SET estado = EXCLUDED.estado, valor_computo = EXCLUDED.valor_computo`,
          [item.alumno_id, item.curso_id, item.fecha, tipoEspacio, estadoBD, valor, req.usuario.id, item.sync_uuid || null]
        );
      }
    }

    await client.query('COMMIT');
    return res.status(200).json({ exito: true, mensaje: 'Sincronización offline completada' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error sincronizando datos offline:', error.message);
    return res.status(500).json({ error: 'Error interno al sincronizar borradores.' });
  } finally {
    client.release();
  }
});

module.exports = router;