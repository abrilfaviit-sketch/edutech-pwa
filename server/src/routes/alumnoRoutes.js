const express = require('express');
const router = express.Router();
const multer = require('multer');
const { authMiddleware } = require('../middleware/authMiddleware');
const { permitirRoles } = require('../middleware/roleMiddleware');
const {
  obtenerAlumnos,
  getDashboardCompleto,
  getMisMaterias,
  getMisAsistencias,
  getMisCalificaciones,
  getMisTareas,
  entregarTarea,
  inscribirMesa,
  sincronizarOffline
} = require('../controllers/alumnoController');

const upload = multer({ storage: multer.memoryStorage() });

router.use(authMiddleware);

// Lista general de alumnos (Preceptor, Profesor, Directivo)
router.get('/', permitirRoles(2, 3, 4, 'preceptor', 'profesor', 'docente', 'director', 'directora', 'directivo'), obtenerAlumnos);

// Panel del alumno
router.get('/dashboard-completo', getDashboardCompleto);
router.get('/materias', getMisMaterias);
router.get('/asistencias', getMisAsistencias);
router.get('/calificaciones', getMisCalificaciones);
router.get('/tareas', getMisTareas);
router.post('/entregar-tarea', upload.single('archivo'), entregarTarea);
router.post('/mesas/inscribir', inscribirMesa);
router.post('/sync/:tipo', sincronizarOffline);

module.exports = router;