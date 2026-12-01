const express = require('express');
const router = express.Router();
const multer = require('multer');
const {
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
} = require('../controllers/profesorController');

const { authMiddleware } = require('../middleware/authMiddleware');
const { permitirRoles } = require('../middleware/roleMiddleware');

const upload = multer({ storage: multer.memoryStorage() });

router.use(authMiddleware);
router.use(permitirRoles(3, 4, 'profesor', 'docente', 'director', 'directora', 'directivo'));

router.get('/dashboard-completo', getDashboardCompleto);
router.post('/asistencia', registrarAsistencia);
router.post('/tareas', upload.single('archivo'), crearTarea);
router.patch('/tareas/corregir', corregirEntrega);
router.post('/planificaciones', upload.single('archivo'), registrarPlanificacion);
router.patch('/notas', actualizarNota);
router.post('/notas/planilla', guardarPlanillaNotas);
router.patch('/mesas/estado', cambiarEstadoMesaDocente);
router.post('/avisos', publicarAviso);
router.post('/sync/:tipo', sincronizarOffline);

module.exports = router;