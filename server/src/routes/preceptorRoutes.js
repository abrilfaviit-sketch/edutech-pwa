const { Router } = require('express');
const { authMiddleware } = require('../middleware/authMiddleware.js');
const { permitirRoles } = require('../middleware/roleMiddleware.js');
const preceptorController = require('../controllers/preceptorController.js');

const router = Router();
router.use(authMiddleware);
router.use(permitirRoles(2, 4, 'preceptor', 'director', 'directora', 'directivo'));

router.get('/cursos', preceptorController.getCursos);
router.get('/alumnos', preceptorController.getAlumnos);
router.get('/dashboard-completo', preceptorController.getDashboardCompleto);
router.post('/asistencia', preceptorController.registrarAsistencia);
router.get('/sanciones', preceptorController.getSanciones);
router.post('/sanciones', preceptorController.registrarSancion);
router.patch('/justificaciones', preceptorController.justificarFalta);
router.post('/sync/:tipo', preceptorController.sincronizarOffline);

module.exports = router;