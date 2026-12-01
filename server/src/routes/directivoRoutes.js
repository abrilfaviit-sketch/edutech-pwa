const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const { permitirRoles } = require('../middleware/roleMiddleware');
const {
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
} = require('../controllers/directivoController');

// Todas las rutas del directivo protegidas con JWT y rol Director/Directora
router.use(authMiddleware);
router.use(permitirRoles(4, 'director', 'directora', 'directivo'));

router.get('/resumen', getResumen);
router.get('/dashboard-completo', getDashboardCompleto);

router.post('/alumnos/matricular', matricularAlumno);
router.post('/actas', registrarActa);

router.post('/profesores', crearDocente);
router.patch('/profesores/asistencia', toggleAsistenciaDocente);
router.patch('/profesores/habilitacion', toggleHabilitacionDocente);

router.patch('/planificaciones', actualizarEstadoPlanificacion);
router.post('/divisiones', crearDivision);
router.post('/malla-curricular', agregarMateriaMalla);
router.post('/mesas', crearMesaExamen);

module.exports = router;