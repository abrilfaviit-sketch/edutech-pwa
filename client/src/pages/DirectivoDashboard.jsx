import { useState, useEffect, useCallback, useRef } from 'react';
import {
  School,
  LogOut,
  Users,
  BookOpen,
  Loader2,
  GraduationCap,
  UserCheck
} from 'lucide-react';
import jsPDF from 'jspdf';
import api from '../services/api';

export default function DirectivoDashboard({ usuario, onLogout, onCerrarSesion, alumnos: alumnosProp = [], setAlumnos: setAlumnosProp }) {
  const STORAGE_CACHE_KEY = 'ls_directivo_cache';
  const STORAGE_SYNC_KEY = 'ls_pending_sync_directivo';

  const leerStorage = (clave, valorDefecto) => {
    try {
      const raw = localStorage.getItem(clave);
      return raw ? JSON.parse(raw) : valorDefecto;
    } catch {
      return valorDefecto;
    }
  };

  const datosUsuario = usuario || leerStorage('usuario', null) || {};

  //estados principales
  const [activeTab, setActiveTab] = useState('inicio');
  const [cargando, setCargando] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendientesSync, setPendientesSync] = useState(() => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    return Array.isArray(pendientes) ? pendientes.length : 0;
  });
  const [mensajeExito, setMensajeExito] = useState('');
  const [filtroBusqueda, setFiltroBusqueda] = useState('');
  const [cursoFiltro, setCursoFiltro] = useState('Todos');
  const notificacionTimerRef = useRef(null);

  // colecciones de supabase
  const [metricas, setMetricas] = useState({
    totalAlumnos: 0,
    totalProfesores: 0,
    asistenciaPromedio: '0%'
  });
  const [alumnosLocal, setAlumnosLocal] = useState([]);
  const [profesores, setProfesores] = useState([]);
  const [preceptores, setPreceptores] = useState([]);
  const [divisiones, setDivisiones] = useState([]);
  const [mallaCurricular, setMallaCurricular] = useState([]);
  const [ultimasNotas, setUltimasNotas] = useState([]);
  const [planificaciones, setPlanificaciones] = useState([]);
  const [mesasExamen, setMesasExamen] = useState([]);
  const [actasAdvertencias, setActasAdvertencias] = useState([]);
  const [accesoPadres, setAccesoPadres] = useState({ consultaron: 0, sinAcceso: 0 });

  //estados del form
  const [nuevaMatricula, setNuevaMatricula] = useState({ nombre: '', dni: '', email: '', curso: '' });
  const [nuevoDocente, setNuevoDocente] = useState({ nombre: '', email: '', especialidad: '', horario: '', cursoAsignado: '' });
  const [nuevaDivision, setNuevaDivision] = useState({ anio: '5°', division: 'A', especialidad: 'Programación', turno: 'Mañana', preceptor: '' });
  const [nuevaMateriaMalla, setNuevaMateriaMalla] = useState({ nombre: '', curso: '', horasSemanales: '4', modalidad: 'Teoría', profesor: '' });
  const [nuevaActa, setNuevaActa] = useState({ alumnoNombre: '', tipo: 'Advertencia', motivo: '' });
  const [nuevaMesa, setNuevaMesa] = useState({ materiaNombre: '', curso: '', tipo: 'Regular', fecha: '', hora: '', aula: '' });
  const [modalInscriptos, setModalInscriptos] = useState({ abierto: false, mesa: null });

  const alumnos = alumnosProp.length > 0 ? alumnosProp : alumnosLocal;

  const actualizarAlumnos = (updater) => {
    setAlumnosLocal(updater);
    if (setAlumnosProp) {
      setAlumnosProp(updater);
    }
  };

  //Funciones auxiliares
  const handleSalir = () => {
    if (onLogout) onLogout();
    else if (onCerrarSesion) onCerrarSesion();
    else {
      localStorage.clear();
      sessionStorage.clear();
      window.location.reload();
    }
  };

  const mostrarNotificacion = useCallback((texto) => {
    setMensajeExito(texto);
    if (notificacionTimerRef.current) {
      clearTimeout(notificacionTimerRef.current);
    }
    notificacionTimerRef.current = setTimeout(() => setMensajeExito(''), 3500);
  }, []);

  const guardarEnColaOffline = (tipo, payload) => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    const lista = Array.isArray(pendientes) ? pendientes : [];
    lista.push({ tipo, payload, timestamp: new Date().toISOString() });
    localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(lista));
    setPendientesSync(lista.length);
  };

  const cargarDatosDirectivo = useCallback(async () => {
    try {
      setCargando(true);
      const [resResumen, resDashboard] = await Promise.allSettled([
        api.get('/directivo/resumen'),
        api.get('/directivo/dashboard-completo')
      ]);

      if (resResumen.status === 'rejected' && resDashboard.status === 'rejected') {
        throw new Error('Sin conexión con el servidor');
      }

      const dataResumen = resResumen.status === 'fulfilled' ? resResumen.value?.data : null;
      const dataDash = resDashboard.status === 'fulfilled' ? resDashboard.value?.data : null;

      const metricasCargadas = dataResumen || dataDash?.metricas || {
        totalAlumnos: dataDash?.alumnos?.length || 0,
        totalProfesores: dataDash?.profesores?.length || 0,
        asistenciaPromedio: '0%'
      };

      const dataCompleta = {
        metricas: metricasCargadas,
        alumnos: dataDash?.alumnos || [],
        profesores: dataDash?.profesores || [],
        preceptores: dataDash?.preceptores || [],
        divisiones: dataDash?.divisiones || [],
        mallaCurricular: dataDash?.mallaCurricular || [],
        ultimasNotas: dataDash?.ultimasNotas || [],
        planificaciones: dataDash?.planificaciones || [],
        mesasExamen: dataDash?.mesasExamen || [],
        actasAdvertencias: dataDash?.actasAdvertencias || [],
        accesoPadres: dataDash?.accesoPadres || { consultaron: 0, sinAcceso: 0 }
      };

      setMetricas(dataCompleta.metricas);
      setAlumnosLocal(dataCompleta.alumnos);
      if (setAlumnosProp && dataCompleta.alumnos.length > 0) {
        setAlumnosProp(dataCompleta.alumnos);
      }
      setProfesores(dataCompleta.profesores);
      setPreceptores(dataCompleta.preceptores);
      setDivisiones(dataCompleta.divisiones);
      setMallaCurricular(dataCompleta.mallaCurricular);
      setUltimasNotas(dataCompleta.ultimasNotas);
      setPlanificaciones(dataCompleta.planificaciones);
      setMesasExamen(dataCompleta.mesasExamen);
      setActasAdvertencias(dataCompleta.actasAdvertencias);
      setAccesoPadres(dataCompleta.accesoPadres);

      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(dataCompleta));
    } catch {
      const cache = leerStorage(STORAGE_CACHE_KEY, null);
      if (cache) {
        setMetricas(cache.metricas || { totalAlumnos: 0, totalProfesores: 0, asistenciaPromedio: '0%' });
        setAlumnosLocal(cache.alumnos || []);
        setProfesores(cache.profesores || []);
        setPreceptores(cache.preceptores || []);
        setDivisiones(cache.divisiones || []);
        setMallaCurricular(cache.mallaCurricular || []);
        setUltimasNotas(cache.ultimasNotas || []);
        setPlanificaciones(cache.planificaciones || []);
        setMesasExamen(cache.mesasExamen || []);
        setActasAdvertencias(cache.actasAdvertencias || []);
        setAccesoPadres(cache.accesoPadres || { consultaron: 0, sinAcceso: 0 });
      }
      mostrarNotificacion('Servidor no disponible. Funcionando en modo local.');
    } finally {
      setCargando(false);
    }
  }, [mostrarNotificacion, setAlumnosProp]);

  const sincronizarPendientesConSupabase = useCallback(async () => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    if (!Array.isArray(pendientes) || pendientes.length === 0) return;

    const errores = [];

    for (const item of pendientes) {
      try {
        if (item.tipo === 'matricula') {
          await api.post('/directivo/alumnos/matricular', item.payload);
        } else if (item.tipo === 'acta-advertencia') {
          await api.post('/directivo/actas', item.payload);
        } else if (item.tipo === 'nuevo-docente') {
          await api.post('/directivo/profesores', item.payload);
        } else if (item.tipo === 'asistencia-docente') {
          await api.patch('/directivo/profesores/asistencia', item.payload);
        } else if (item.tipo === 'habilitacion-docente') {
          await api.patch('/directivo/profesores/habilitacion', item.payload);
        } else if (item.tipo === 'planificacion-estado') {
          await api.patch('/directivo/planificaciones', item.payload);
        } else if (item.tipo === 'nueva-division') {
          await api.post('/directivo/divisiones', item.payload);
        } else if (item.tipo === 'malla-curricular') {
          await api.post('/directivo/malla-curricular', item.payload);
        } else if (item.tipo === 'nueva-mesa') {
          await api.post('/directivo/mesas', item.payload);
        } else {
          await api.post(`/directivo/sync/${item.tipo}`, item.payload);
        }
      } catch {
        errores.push(item);
      }
    }

    if (errores.length === 0) {
      localStorage.removeItem(STORAGE_SYNC_KEY);
      setPendientesSync(0);
      mostrarNotificacion('¡Todos los datos offline se sincronizaron con Supabase!');
      cargarDatosDirectivo();
    } else {
      localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(errores));
      setPendientesSync(errores.length);
    }
  }, [cargarDatosDirectivo, mostrarNotificacion]);

  //efectos
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      mostrarNotificacion('Conexión reestablecida. Sincronizando datos pendientes...');
      sincronizarPendientesConSupabase();
    };

    const handleOffline = () => {
      setIsOnline(false);
      mostrarNotificacion('Modo Offline: Los cambios se guardarán localmente hasta recuperar señal.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (notificacionTimerRef.current) clearTimeout(notificacionTimerRef.current);
    };
  }, [mostrarNotificacion, sincronizarPendientesConSupabase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    cargarDatosDirectivo();
  }, [cargarDatosDirectivo]);

  // operaciones y eventos
  const profesoresHabilitados = profesores.filter(p => p.habilitado !== false);
  const profesoresAusentesHoy = profesores.filter(p => p.ausenteHoy === true);
  const totalPadres = (accesoPadres.consultaron || 0) + (accesoPadres.sinAcceso || 0);
  const porcentajePadres = totalPadres > 0 ? Math.round((accesoPadres.consultaron / totalPadres) * 100) : 0;

  const totalAlumnosMostrado = alumnos.length > 0 ? alumnos.length : (metricas.totalAlumnos || 0);
  const totalProfesoresMostrado = profesores.length > 0 ? profesores.length : (metricas.totalProfesores || 0);

  const alumnosFiltrados = alumnos.filter(a => {
    const coincideCurso = cursoFiltro === 'Todos' || a.curso === cursoFiltro;
    const coincideTexto = (a.nombre || '').toLowerCase().includes(filtroBusqueda.toLowerCase()) ||
      String(a.dni || '').includes(filtroBusqueda);
    return coincideCurso && coincideTexto;
  });

  const handleMatricularAlumno = async (e) => {
    e.preventDefault();
    const nombreLimpio = nuevaMatricula.nombre.trim();
    const dniLimpio = nuevaMatricula.dni.trim();
    const cursoLimpio = nuevaMatricula.curso.trim();

    if (!nombreLimpio || !dniLimpio || !cursoLimpio) {
      mostrarNotificacion('Completá nombre, DNI y curso para matricular al alumno.');
      return;
    }

    const yaMatriculado = alumnos.some(
      a => String(a.dni).trim() === dniLimpio && a.curso === cursoLimpio
    );

    if (yaMatriculado) {
      mostrarNotificacion('Alumno ya matriculado al curso.');
      return;
    }

    const alumnoNuevo = {
      id: Date.now(),
      nombre: nombreLimpio,
      dni: dniLimpio,
      email: nuevaMatricula.email.trim(),
      curso: cursoLimpio,
      promedio: 0,
      faltasTotales: 0,
      estado: 'Presente'
    };

    actualizarAlumnos(prev => [alumnoNuevo, ...prev]);
    setNuevaMatricula({ nombre: '', dni: '', email: '', curso: '' });

    if (!isOnline) {
      guardarEnColaOffline('matricula', alumnoNuevo);
      mostrarNotificacion('Matriculación guardada localmente (Offline).');
      return;
    }

    try {
      await api.post('/directivo/alumnos/matricular', alumnoNuevo);
      mostrarNotificacion('¡Alumno matriculado con éxito al curso!');
    } catch {
      guardarEnColaOffline('matricula', alumnoNuevo);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleRegistrarActa = async (e) => {
    e.preventDefault();
    if (!nuevaActa.alumnoNombre.trim() || !nuevaActa.motivo.trim()) return;

    const actaNueva = {
      id: Date.now(),
      alumnoNombre: nuevaActa.alumnoNombre.trim(),
      tipo: nuevaActa.tipo,
      motivo: nuevaActa.motivo.trim(),
      fecha: new Date().toLocaleDateString()
    };

    setActasAdvertencias(prev => [actaNueva, ...prev]);
    setNuevaActa({ alumnoNombre: '', tipo: 'Advertencia', motivo: '' });

    if (!isOnline) {
      guardarEnColaOffline('acta-advertencia', actaNueva);
      mostrarNotificacion('Acta registrada localmente (Offline).');
      return;
    }

    try {
      await api.post('/directivo/actas', actaNueva);
      mostrarNotificacion('¡Acta registrada en el historial institucional!');
    } catch {
      guardarEnColaOffline('acta-advertencia', actaNueva);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleCrearDocente = async (e) => {
    e.preventDefault();
    const nombreLimpio = nuevoDocente.nombre.trim();
    const emailLimpio = nuevoDocente.email.trim().toLowerCase();
    if (!nombreLimpio || !emailLimpio) return;

    const emailDuplicado = profesores.some(p => (p.email || '').toLowerCase() === emailLimpio);
    if (emailDuplicado) {
      mostrarNotificacion('Ya existe un docente registrado con ese email.');
      return;
    }

    const docenteCreado = {
      id: Date.now(),
      nombre: nombreLimpio,
      email: emailLimpio,
      especialidad: nuevoDocente.especialidad.trim() || 'General',
      horario: nuevoDocente.horario.trim() || 'Turno Mañana',
      cursoAsignado: nuevoDocente.cursoAsignado.trim() || 'Sin asignar',
      habilitado: true,
      ausenteHoy: false
    };

    setProfesores(prev => [docenteCreado, ...prev]);
    setNuevoDocente({ nombre: '', email: '', especialidad: '', horario: '', cursoAsignado: '' });

    if (!isOnline) {
      guardarEnColaOffline('nuevo-docente', docenteCreado);
      mostrarNotificacion('Docente guardado localmente (Offline).');
      return;
    }

    try {
      await api.post('/directivo/profesores', docenteCreado);
      mostrarNotificacion('¡Docente registrado y habilitado correctamente!');
    } catch {
      guardarEnColaOffline('nuevo-docente', docenteCreado);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleToggleAusenciaDocente = async (profesorId) => {
    const actual = profesores.find(p => p.id === profesorId);
    if (!actual) return;
    const nuevoValor = !actual.ausenteHoy;

    setProfesores(prev => prev.map(p => p.id === profesorId ? { ...p, ausenteHoy: nuevoValor } : p));

    const payload = { profesorId, ausenteHoy: nuevoValor };
    if (!isOnline) {
      guardarEnColaOffline('asistencia-docente', payload);
      return;
    }

    try {
      await api.patch('/directivo/profesores/asistencia', payload);
    } catch {
      guardarEnColaOffline('asistencia-docente', payload);
    }
  };

  const handleToggleHabilitadoDocente = async (profesorId) => {
    const actual = profesores.find(p => p.id === profesorId);
    if (!actual) return;
    const nuevoEstado = actual.habilitado === false;

    setProfesores(prev => prev.map(p => p.id === profesorId ? { ...p, habilitado: nuevoEstado } : p));

    const payload = { profesorId, habilitado: nuevoEstado };
    if (!isOnline) {
      guardarEnColaOffline('habilitacion-docente', payload);
      return;
    }

    try {
      await api.patch('/directivo/profesores/habilitacion', payload);
    } catch {
      guardarEnColaOffline('habilitacion-docente', payload);
    }
  };

  const handleCambiarEstadoPlanificacion = async (planId, nuevoEstado) => {
    const payload = { planId, estado: nuevoEstado };
    setPlanificaciones(prev => prev.map(p => p.id === planId ? { ...p, estado: nuevoEstado } : p));

    if (!isOnline) {
      guardarEnColaOffline('planificacion-estado', payload);
      mostrarNotificacion(`Planificación marcada como ${nuevoEstado} (Offline).`);
      return;
    }

    try {
      await api.patch('/directivo/planificaciones', payload);
      mostrarNotificacion(`¡Planificación actualizada a ${nuevoEstado}!`);
    } catch {
      guardarEnColaOffline('planificacion-estado', payload);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleCrearDivision = async (e) => {
    e.preventDefault();
    const nombreCompleto = `${nuevaDivision.anio} ${nuevaDivision.division}`;

    const existeDivision = divisiones.some(
      d => d.nombre === nombreCompleto && d.turno === nuevaDivision.turno
    );
    if (existeDivision) {
      mostrarNotificacion('Esa división y turno ya existen en el ciclo lectivo.');
      return;
    }

    const divisionCreada = {
      id: Date.now(),
      nombre: nombreCompleto,
      anio: nuevaDivision.anio,
      division: nuevaDivision.division,
      especialidad: nuevaDivision.especialidad.trim() || 'Técnica',
      turno: nuevaDivision.turno,
      preceptor: nuevaDivision.preceptor.trim() || 'Por asignar'
    };

    setDivisiones(prev => [...prev, divisionCreada]);
    setNuevaDivision({ anio: '5°', division: 'A', especialidad: 'Programación', turno: 'Mañana', preceptor: '' });

    if (!isOnline) {
      guardarEnColaOffline('nueva-division', divisionCreada);
      mostrarNotificacion('División guardada localmente (Offline).');
      return;
    }

    try {
      await api.post('/directivo/divisiones', divisionCreada);
      mostrarNotificacion('¡División creada correctamente!');
    } catch {
      guardarEnColaOffline('nueva-division', divisionCreada);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleAgregarMateriaMalla = async (e) => {
    e.preventDefault();
    if (!nuevaMateriaMalla.nombre.trim() || !nuevaMateriaMalla.curso.trim()) return;

    const materiaNueva = {
      id: Date.now(),
      nombre: nuevaMateriaMalla.nombre.trim(),
      curso: nuevaMateriaMalla.curso.trim(),
      horasSemanales: parseInt(nuevaMateriaMalla.horasSemanales, 10) || 4,
      modalidad: nuevaMateriaMalla.modalidad,
      profesor: nuevaMateriaMalla.profesor.trim() || 'Por asignar'
    };

    setMallaCurricular(prev => [materiaNueva, ...prev]);
    setNuevaMateriaMalla({ nombre: '', curso: '', horasSemanales: '4', modalidad: 'Teoría', profesor: '' });

    if (!isOnline) {
      guardarEnColaOffline('malla-curricular', materiaNueva);
      mostrarNotificacion('Materia agregada localmente a la malla.');
      return;
    }

    try {
      await api.post('/directivo/malla-curricular', materiaNueva);
      mostrarNotificacion('¡Materia agregada a la malla curricular!');
    } catch {
      guardarEnColaOffline('malla-curricular', materiaNueva);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleCrearMesa = async (e) => {
    e.preventDefault();
    const materiaLimpia = nuevaMesa.materiaNombre.trim();
    const cursoLimpio = nuevaMesa.curso.trim();
    if (!materiaLimpia || !cursoLimpio || !nuevaMesa.fecha) return;

    const mesaDuplicada = mesasExamen.some(
      m => (m.materiaNombre || '').toLowerCase() === materiaLimpia.toLowerCase() &&
        m.curso === cursoLimpio &&
        m.fecha === nuevaMesa.fecha &&
        m.tipo === nuevaMesa.tipo
    );
    if (mesaDuplicada) {
      mostrarNotificacion('Ya existe una mesa programada para esa materia, fecha y tipo.');
      return;
    }

    const mesaCreada = {
      id: Date.now(),
      materiaNombre: materiaLimpia,
      curso: cursoLimpio,
      tipo: nuevaMesa.tipo,
      fecha: nuevaMesa.fecha,
      hora: nuevaMesa.hora.trim() || '08:00 hs',
      aula: nuevaMesa.aula.trim() || 'Aula 1',
      estadoInscripcion: 'Abierta',
      estadoDocente: 'Pendiente',
      inscriptos: []
    };

    setMesasExamen(prev => [mesaCreada, ...prev]);
    setNuevaMesa({ materiaNombre: '', curso: '', tipo: 'Regular', fecha: '', hora: '', aula: '' });

    if (!isOnline) {
      guardarEnColaOffline('nueva-mesa', mesaCreada);
      mostrarNotificacion('Mesa de examen guardada localmente (Offline).');
      return;
    }

    try {
      await api.post('/directivo/mesas', mesaCreada);
      mostrarNotificacion('¡Mesa de examen convocada con éxito!');
    } catch {
      guardarEnColaOffline('nueva-mesa', mesaCreada);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const handleDescargarActaMesaPDF = (mesa) => {
    const doc = new jsPDF();

    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, 210, 30, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('ACTA VOLANTE DE MESA DE EXAMEN', 15, 18);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Ciclo Lectivo 2026', 165, 18);

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(10);
    doc.text(`Materia: ${mesa.materiaNombre}`, 15, 45);
    doc.text(`Curso: ${mesa.curso} • Condición: ${mesa.tipo}`, 15, 53);
    doc.text(`Fecha: ${mesa.fecha} • Hora: ${mesa.hora} • Aula: ${mesa.aula}`, 15, 61);

    doc.line(15, 68, 195, 68);
    doc.setFont('helvetica', 'bold');
    doc.text('NÓMINA DE ALUMNOS INSCRIPTOS', 15, 78);

    let y = 88;
    doc.setFont('helvetica', 'normal');
    const lista = mesa.inscriptos || [];
    if (lista.length > 0) {
      lista.forEach((ins, idx) => {
        if (y > 260) {
          doc.addPage();
          y = 20;
        }
        doc.text(`${idx + 1}. ${ins.nombre} (DNI: ${ins.dni}) - ${ins.condicion || mesa.tipo}`, 15, y);
        y += 8;
      });
    } else {
      doc.text('Sin estudiantes inscriptos a la fecha.', 15, y);
    }

    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Firma Dirección / Tribunal Evaluador', 130, 275);
    doc.save(`Acta_Mesa_${mesa.materiaNombre.replace(/ /g, '_')}.pdf`);
  };

  return (
    <div className="h-screen overflow-hidden bg-slate-100 flex flex-col notranslate" translate="no">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 text-white p-2 rounded-xl">
            <School size={18} />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-slate-800 font-semibold text-sm">
              Rol: <strong className="text-indigo-600">Directivo</strong>
            </span>
            <span className="text-xs bg-slate-100 text-slate-600 px-3 py-1 rounded-lg border font-medium">
              Dirección: {datosUsuario?.nombre || 'María Elena Rodríguez'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {pendientesSync > 0 && (
            <button
              type="button"
              onClick={sincronizarPendientesConSupabase}
              className="px-3 py-1 bg-amber-100 text-amber-800 border border-amber-300 rounded-full text-xs font-bold hover:bg-amber-200 transition cursor-pointer"
            >
              🔄 {pendientesSync} pendientes de sync
            </button>
          )}
          <span className={`px-3 py-1 rounded-full text-xs font-medium border ${isOnline ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
            {isOnline ? '🟢 En Línea' : '🟡 Modo Offline'}
          </span>
          <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-3 py-1 rounded-full text-xs font-medium border border-emerald-200">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>Ciclo Lectivo 2026</span>
          </div>
        </div>
      </header>

      <div className="flex flex-1 h-full min-h-0 overflow-hidden">
        {/* Sidebar del Directivo */}
        <aside className="w-64 shrink-0 bg-slate-900 text-slate-300 p-4 flex flex-col justify-between h-full overflow-y-auto border-r border-slate-800">
          <div className="space-y-6">
            <div className="flex items-center gap-3 px-2">
              <div className="bg-indigo-600 text-white p-2 rounded-xl">
                <School size={20} />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white">Panel Directivo</h2>
                <p className="text-xs text-slate-400">
                  Hola, <strong className="text-indigo-400">{datosUsuario?.nombre || 'Directora'}</strong>
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Panel Institucional</p>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('inicio')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'inicio' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <BookOpen size={16} /> Inicio
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('misDatos')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'misDatos' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <School size={16} /> Datos y Escuela
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('alumnos')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'alumnos' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <Users size={16} /> Alumnos y Matrícula
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('profesores')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'profesores' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <UserCheck size={16} /> Gestión Profesores
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('planificaciones')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'planificaciones' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/></svg>  Planificación Docente
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('divisiones')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'divisiones' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>  Gestión Curricular
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('mesasExamen')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'mesasExamen' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <GraduationCap size={16} /> Mesas de Examen
                </button>
              </nav>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSalir}
            className="w-full flex items-center justify-center gap-2 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg text-sm transition shadow mt-6 cursor-pointer"
          >
            <LogOut size={16} /> Cerrar Sesión
          </button>
        </aside>

        {/* Contenido Principal */}
        <main className="flex-1 h-full overflow-y-auto p-8 relative">
          {mensajeExito && (
            <div className="fixed top-5 right-5 bg-emerald-600 text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-bounce z-50">
              <span>✅</span>
              <span className="text-sm font-semibold">{mensajeExito}</span>
            </div>
          )}

          {cargando ? (
            <div className="flex items-center gap-2 text-slate-500 py-12 justify-center">
              <Loader2 className="animate-spin text-indigo-600" size={24} />
              <span className="text-sm font-medium">Cargando métricas de la institución...</span>
            </div>
          ) : (
            <>
              {activeTab === 'inicio' && (
                /* PESTAÑA: DASHBOARD DIRECTIVO */
                <div className="space-y-6">
                  <div className="border-b border-slate-200 pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Dashboard Directivo</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Bienvenido/a, <strong className="text-slate-700">{datosUsuario?.nombre || 'María Elena Rodríguez'}</strong>
                    </p>
                  </div>

                  <div className="bg-indigo-900 text-white p-6 rounded-2xl shadow-sm space-y-1">
                    <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">Escuela Técnica</span>
                    <h2 className="text-xl font-bold">Escuela Técnica N° 12 "Ing. José B. González"</h2>
                    <p className="text-xs text-indigo-200">Av. del Libertador 8250, Buenos Aires</p>
                  </div>

                  {/* Tarjetas de Métricas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                      <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
                        <GraduationCap size={24} />
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 font-semibold">Total Alumnos</p>
                        <h3 className="text-2xl font-bold text-slate-800">{totalAlumnosMostrado}</h3>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                      <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                        <Users size={24} />
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 font-semibold">Docentes Activos</p>
                        <h3 className="text-2xl font-bold text-slate-800">{totalProfesoresMostrado}</h3>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                      <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
                        <UserCheck size={24} />
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 font-semibold">Asistencia Global</p>
                        <h3 className="text-2xl font-bold text-slate-800">{metricas.asistenciaPromedio || '0%'}</h3>
                      </div>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-xs font-semibold text-slate-500">Prof. Ausentes Hoy</p>
                        <h3 className="text-2xl font-bold text-rose-600 mt-1">{profesoresAusentesHoy.length}</h3>
                      </div>
                      <span className="text-2xl p-3 bg-rose-50 text-rose-600 rounded-xl">⚠️</span>
                    </div>
                  </div>

                  {/* Paneles principales */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Profesores Habilitados */}
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                        <h3 className="font-bold text-slate-800 text-sm">◉ Profesores Habilitados</h3>
                        <button type="button" onClick={() => setActiveTab('profesores')} className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer">
                          Ver todos
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {profesoresHabilitados.length > 0 ? (
                          profesoresHabilitados.slice(0, 4).map(p => (
                            <div key={p.id} className="p-2.5 bg-slate-50 rounded-xl flex justify-between items-center text-xs">
                              <span className="font-bold text-slate-700">{p.nombre}</span>
                              <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full text-[10px] font-bold">
                                Habilitado
                              </span>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-slate-400 text-center py-4">Sin docentes cargados.</p>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 text-center pt-1">
                        {profesoresHabilitados.length} de {profesores.length} habilitados
                      </p>
                    </div>

                    {/* Acceso de Padres */}
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <h3 className="font-bold text-slate-800 text-sm border-b border-slate-100 pb-3">◉ Acceso de Padres</h3>
                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
                          <span className="text-slate-600">Padres que consultaron</span>
                          <span className="font-bold text-slate-800">{accesoPadres.consultaron}</span>
                        </div>
                        <div className="flex justify-between items-center p-2.5 bg-slate-50 rounded-xl">
                          <span className="text-slate-600">Sin acceso aún</span>
                          <span className="font-bold text-slate-800">{accesoPadres.sinAcceso}</span>
                        </div>
                      </div>
                      <div className="space-y-1.5 pt-2">
                        <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${porcentajePadres}%` }}></div>
                        </div>
                        <p className="text-[11px] text-slate-500 text-center font-medium">{porcentajePadres}% de padres activos</p>
                      </div>
                    </div>

                    {/* Últimas Notas Subidas */}
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <h3 className="font-bold text-slate-800 text-sm border-b border-slate-100 pb-3"> ◉ Últimas Notas Subidas</h3>
                      <div className="space-y-2.5">
                        {ultimasNotas.length > 0 ? (
                          ultimasNotas.slice(0, 4).map((n, idx) => (
                            <div key={n.id || idx} className="p-2.5 bg-slate-50 rounded-xl flex justify-between items-center text-xs">
                              <div>
                                <p className="font-bold text-slate-800">{n.alumnoNombre}</p>
                                <p className="text-[10px] text-slate-400">{n.materia}</p>
                              </div>
                              <div className="text-right">
                                <span className="font-extrabold text-indigo-600 block">{n.nota}</span>
                                <span className="text-[10px] text-slate-400">{n.profesor}</span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-slate-400 text-center py-4">Sin notas recientes registradas.</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'misDatos' && (
                /* PESTAÑA: DATOS Y ESCUELA */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Datos Institucionales y Perfil Directivo</h1>
                    <p className="text-xs text-slate-500 mt-1">Información general del establecimiento y autoridades.</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <h2 className="font-bold text-slate-800 border-b border-slate-100 pb-3"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>  Datos del Directivo</h2>
                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between py-1 border-b border-slate-50">
                          <span className="text-slate-500">Nombre completo</span>
                          <span className="font-bold text-slate-800">{datosUsuario?.nombre || 'María Elena Rodríguez'}</span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-slate-50">
                          <span className="text-slate-500">Cargo</span>
                          <span className="font-bold text-slate-800">Directora Institucional</span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-500">Email</span>
                          <span className="font-bold text-slate-800">{datosUsuario?.email || 'direccion@et12.edu.ar'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <h2 className="font-bold text-slate-800 border-b border-slate-100 pb-3"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></svg>  Datos de la Escuela</h2>
                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between py-1 border-b border-slate-50">
                          <span className="text-slate-500">Institución</span>
                          <span className="font-bold text-slate-800 text-right">Escuela Técnica N° 12 "Ing. José B. González"</span>
                        </div>
                        <div className="flex justify-between py-1 border-b border-slate-50">
                          <span className="text-slate-500">Divisiones Activas</span>
                          <span className="font-bold text-slate-800">{divisiones.length}</span>
                        </div>
                        <div className="flex justify-between py-1">
                          <span className="text-slate-500">Preceptores Activos</span>
                          <span className="font-bold text-slate-800">{preceptores.length}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'alumnos' && (
                /* PESTAÑA: ALUMNOS, MATRICULACIÓN Y ACTAS */
                <div className="space-y-8">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Matriculación, Padrón y Actas</h1>
                    <p className="text-xs text-slate-500 mt-1">Inscripción formal de estudiantes por curso y seguimiento de historial institucional.</p>
                  </div>

                  <form onSubmit={handleMatricularAlumno} className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Matricular Alumno en Curso Activo</h2>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                      <input
                        type="text"
                        placeholder="Nombre y Apellido *"
                        value={nuevaMatricula.nombre}
                        onChange={(e) => setNuevaMatricula({ ...nuevaMatricula, nombre: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="text"
                        placeholder="DNI *"
                        value={nuevaMatricula.dni}
                        onChange={(e) => setNuevaMatricula({ ...nuevaMatricula, dni: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="email"
                        placeholder="Email institucional"
                        value={nuevaMatricula.email}
                        onChange={(e) => setNuevaMatricula({ ...nuevaMatricula, email: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <select
                        value={nuevaMatricula.curso}
                        onChange={(e) => setNuevaMatricula({ ...nuevaMatricula, curso: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50 font-medium"
                        required
                      >
                        <option value="">Seleccionar curso *</option>
                        {divisiones.map(d => (
                          <option key={d.id} value={d.nombre}>{d.nombre} ({d.turno})</option>
                        ))}
                        {divisiones.length === 0 && (
                          <>
                            <option value="5° A">5° A</option>
                            <option value="5° B">5° B</option>
                          </>
                        )}
                      </select>
                    </div>
                    <div className="flex justify-end">
                      <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition cursor-pointer">
                        Guardar Matriculación
                      </button>
                    </div>
                  </form>

                  <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      placeholder="Buscar alumno por nombre o DNI..."
                      value={filtroBusqueda}
                      onChange={(e) => setFiltroBusqueda(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 focus:outline-none focus:border-indigo-500"
                    />
                    <select
                      value={cursoFiltro}
                      onChange={(e) => setCursoFiltro(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 font-medium"
                    >
                      <option value="Todos">Todos los cursos</option>
                      {divisiones.map(d => (
                        <option key={d.id} value={d.nombre}>{d.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                        <tr>
                          <th className="p-4">Alumno</th>
                          <th className="p-4">DNI</th>
                          <th className="p-4">Curso</th>
                          <th className="p-4 text-center">Promedio</th>
                          <th className="p-4 text-center">Faltas</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {alumnosFiltrados.length > 0 ? (
                          alumnosFiltrados.map(a => (
                            <tr key={a.id} className="hover:bg-slate-50">
                              <td className="p-4 font-bold text-slate-800">{a.nombre}</td>
                              <td className="p-4 text-xs">{a.dni}</td>
                              <td className="p-4 text-xs">{a.curso}</td>
                              <td className="p-4 text-center font-bold">{a.promedio ?? 0}</td>
                              <td className="p-4 text-center text-xs">{a.faltasTotales ?? a.inasistencias ?? 0}</td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-xs text-slate-400">No se encontraron estudiantes matriculados.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Historial de Actas y Advertencias */}
                  <div className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Historial de Actas y Advertencias</h2>
                    <form onSubmit={handleRegistrarActa} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <input
                        type="text"
                        placeholder="Nombre del alumno *"
                        value={nuevaActa.alumnoNombre}
                        onChange={(e) => setNuevaActa({ ...nuevaActa, alumnoNombre: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <select
                        value={nuevaActa.tipo}
                        onChange={(e) => setNuevaActa({ ...nuevaActa, tipo: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        <option value="Advertencia">Advertencia</option>
                        <option value="Acta">Acta Académica</option>
                        <option value="Citacion">Citación a Tutor</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Motivo / Detalle *"
                        value={nuevaActa.motivo}
                        onChange={(e) => setNuevaActa({ ...nuevaActa, motivo: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <button type="submit" className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs rounded-lg cursor-pointer">
                        Registrar Acta
                      </button>
                    </form>

                    <div className="divide-y text-xs">
                      {actasAdvertencias.length > 0 ? (
                        actasAdvertencias.map(act => (
                          <div key={act.id} className="py-2.5 flex justify-between items-center">
                            <div>
                              <span className="font-bold text-slate-800">{act.alumnoNombre}</span>
                              <span className="text-slate-500 ml-2">• {act.motivo}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">{act.tipo}</span>
                              <span className="text-slate-400">{act.fecha}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="py-4 text-center text-slate-400">Sin actas o advertencias registradas.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'profesores' && (
                /* PESTAÑA: GESTIÓN PROFESORES */
                <div className="space-y-8">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Gestión de Personal Docente</h1>
                    <p className="text-xs text-slate-500 mt-1">Alta de profesores, asignación de cursos, horarios y control de asistencia docente.</p>
                  </div>

                  <form onSubmit={handleCrearDocente} className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Registrar Nuevo Docente</h2>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                      <input
                        type="text"
                        placeholder="Nombre completo *"
                        value={nuevoDocente.nombre}
                        onChange={(e) => setNuevoDocente({ ...nuevoDocente, nombre: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="email"
                        placeholder="Email institucional *"
                        value={nuevoDocente.email}
                        onChange={(e) => setNuevoDocente({ ...nuevoDocente, email: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Especialidad / Área"
                        value={nuevoDocente.especialidad}
                        onChange={(e) => setNuevoDocente({ ...nuevoDocente, especialidad: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <input
                        type="text"
                        placeholder="Curso asignado (ej: 5° A)"
                        value={nuevoDocente.cursoAsignado}
                        onChange={(e) => setNuevoDocente({ ...nuevoDocente, cursoAsignado: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <input
                        type="text"
                        placeholder="Horario (ej: Lun-Vie 8-12)"
                        value={nuevoDocente.horario}
                        onChange={(e) => setNuevoDocente({ ...nuevoDocente, horario: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition cursor-pointer">
                        Agregar Docente
                      </button>
                    </div>
                  </form>

                  <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                        <tr>
                          <th className="p-4">Docente</th>
                          <th className="p-4">Especialidad / Curso</th>
                          <th className="p-4">Horario</th>
                          <th className="p-4 text-center">Estado</th>
                          <th className="p-4 text-center">Asistencia Hoy</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {profesores.length > 0 ? (
                          profesores.map(p => (
                            <tr key={p.id} className="hover:bg-slate-50">
                              <td className="p-4">
                                <p className="font-bold text-slate-800">{p.nombre}</p>
                                <p className="text-[11px] text-slate-400">{p.email}</p>
                              </td>
                              <td className="p-4 text-xs">
                                <span className="block font-medium">{p.especialidad || 'General'}</span>
                                <span className="text-[11px] text-slate-400">{p.cursoAsignado || 'Cursos asignados'}</span>
                              </td>
                              <td className="p-4 text-xs">{p.horario || 'Asignado'}</td>
                              <td className="p-4 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHabilitadoDocente(p.id)}
                                  className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                                    p.habilitado !== false
                                      ? 'bg-indigo-100 text-indigo-700 border border-indigo-200'
                                      : 'bg-slate-200 text-slate-600'
                                  }`}
                                >
                                  {p.habilitado !== false ? 'Habilitado' : 'Deshabilitado'}
                                </button>
                              </td>
                              <td className="p-4 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleToggleAusenciaDocente(p.id)}
                                  className={`px-3 py-1 rounded-full text-xs font-bold transition cursor-pointer ${
                                    p.ausenteHoy ? 'bg-rose-100 text-rose-700 border border-rose-200' : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                  }`}
                                >
                                  {p.ausenteHoy ? 'Ausente Hoy' : 'Presente'}
                                </button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={5} className="p-6 text-center text-xs text-slate-400">Sin profesores registrados.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'planificaciones' && (
                /* PESTAÑA: PLANIFICACIÓN DOCENTE */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Planificaciones Docentes</h1>
                    <p className="text-xs text-slate-500 mt-1">Revisión y aprobación institucional de programas y proyectos pedagógicos.</p>
                  </div>

                  <div className="space-y-3">
                    {planificaciones.length > 0 ? (
                      planificaciones.map(plan => (
                        <div key={plan.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                          <div className="space-y-1 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-slate-800 text-sm">{plan.materia} ({plan.curso})</h3>
                              <span className="text-xs text-indigo-600 font-semibold">• {plan.periodo}</span>
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                                plan.estado === 'Aprobado'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                              }`}>
                                {plan.estado}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600">{plan.descripcion}</p>
                            <p className="text-[11px] text-slate-400">Docente: {plan.docenteNombre || 'Titular'} • Fecha: {plan.fechaSubida}</p>
                          </div>

                          <div className="flex gap-2">
                            {plan.estado !== 'Aprobado' && (
                              <button
                                type="button"
                                onClick={() => handleCambiarEstadoPlanificacion(plan.id, 'Aprobado')}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition cursor-pointer"
                              >
                                ✓ Aprobar
                              </button>
                            )}
                            {plan.estado !== 'En Revisión' && (
                              <button
                                type="button"
                                onClick={() => handleCambiarEstadoPlanificacion(plan.id, 'En Revisión')}
                                className="px-4 py-2 bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-xs rounded-xl border border-amber-200 transition cursor-pointer"
                              >
                                Marcar en Revisión
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay planificaciones enviadas por los docentes.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'divisiones' && (
                /* PESTAÑA: GESTIÓN CURRICULAR, DIVISIONES Y MALLA */
                <div className="space-y-8">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Gestión Curricular, Divisiones y Horarios</h1>
                    <p className="text-xs text-slate-500 mt-1">Estructuración de cursos, modalidades, carga horaria y malla curricular.</p>
                  </div>

                  <form onSubmit={handleCrearDivision} className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Crear Nueva División</h2>
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                      <select
                        value={nuevaDivision.anio}
                        onChange={(e) => setNuevaDivision({ ...nuevaDivision, anio: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        {['1°', '2°', '3°', '4°', '5°', '6°'].map(a => <option key={a} value={a}>{a} Año</option>)}
                      </select>
                      <select
                        value={nuevaDivision.division}
                        onChange={(e) => setNuevaDivision({ ...nuevaDivision, division: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        {['A', 'B', 'C', 'D'].map(d => <option key={d} value={d}>División {d}</option>)}
                      </select>
                      <input
                        type="text"
                        placeholder="Especialidad / Modalidad"
                        value={nuevaDivision.especialidad}
                        onChange={(e) => setNuevaDivision({ ...nuevaDivision, especialidad: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <select
                        value={nuevaDivision.turno}
                        onChange={(e) => setNuevaDivision({ ...nuevaDivision, turno: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        <option value="Mañana">Turno Mañana</option>
                        <option value="Tarde">Turno Tarde</option>
                        <option value="Vespertino">Turno Vespertino</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Preceptor a cargo"
                        value={nuevaDivision.preceptor}
                        onChange={(e) => setNuevaDivision({ ...nuevaDivision, preceptor: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition cursor-pointer">
                        Guardar División
                      </button>
                    </div>
                  </form>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {divisiones.length > 0 ? (
                      divisiones.map(div => (
                        <div key={div.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
                          <div className="flex justify-between items-center">
                            <h3 className="font-bold text-slate-800 text-base">{div.nombre}</h3>
                            <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2.5 py-0.5 rounded-full">
                              {div.turno}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">Modalidad: <strong>{div.especialidad}</strong></p>
                          <p className="text-xs text-slate-500">Preceptor: <strong>{div.preceptor || 'Por asignar'}</strong></p>
                        </div>
                      ))
                    ) : (
                      <div className="col-span-3 bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay divisiones creadas en este ciclo lectivo.
                      </div>
                    )}
                  </div>

                  {/* Malla Curricular y Cargas Horarias */}
                  <div className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Malla Curricular y Cargas Horarias</h2>
                    <form onSubmit={handleAgregarMateriaMalla} className="grid grid-cols-1 md:grid-cols-5 gap-3">
                      <input
                        type="text"
                        placeholder="Nombre de la materia *"
                        value={nuevaMateriaMalla.nombre}
                        onChange={(e) => setNuevaMateriaMalla({ ...nuevaMateriaMalla, nombre: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Curso (ej: 5° A) *"
                        value={nuevaMateriaMalla.curso}
                        onChange={(e) => setNuevaMateriaMalla({ ...nuevaMateriaMalla, curso: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="number"
                        min="1"
                        max="20"
                        placeholder="Horas semanales"
                        value={nuevaMateriaMalla.horasSemanales}
                        onChange={(e) => setNuevaMateriaMalla({ ...nuevaMateriaMalla, horasSemanales: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <select
                        value={nuevaMateriaMalla.modalidad}
                        onChange={(e) => setNuevaMateriaMalla({ ...nuevaMateriaMalla, modalidad: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        <option value="Teoría">Teoría</option>
                        <option value="Taller">Taller Técnico</option>
                      </select>
                      <button type="submit" className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg cursor-pointer">
                        Agregar a Malla
                      </button>
                    </form>

                    <div className="divide-y text-xs">
                      {mallaCurricular.length > 0 ? (
                        mallaCurricular.map(mat => (
                          <div key={mat.id} className="py-2.5 flex justify-between items-center">
                            <div>
                              <span className="font-bold text-slate-800">{mat.nombre}</span>
                              <span className="text-slate-500 ml-2">({mat.curso}) • Prof. {mat.profesor || 'Por asignar'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 bg-slate-100 rounded-md font-semibold text-slate-600">{mat.modalidad}</span>
                              <span className="font-bold text-indigo-600">{mat.horasSemanales} hs/sem</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="py-4 text-center text-slate-400">Sin asignaturas cargadas en la malla curricular.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'mesasExamen' && (
                /* PESTAÑA: MESAS DE EXAMEN */
                <div className="space-y-8">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Mesas de Examen</h1>
                    <p className="text-xs text-slate-500 mt-1">Convocatoria oficial de fechas, asignación de aulas y descarga de actas.</p>
                  </div>

                  <form onSubmit={handleCrearMesa} className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
                    <h2 className="text-base font-bold text-slate-800 border-b pb-2">Programar Nuevo Llamado</h2>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <input
                        type="text"
                        placeholder="Materia *"
                        value={nuevaMesa.materiaNombre}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, materiaNombre: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Curso (ej: 5° A) *"
                        value={nuevaMesa.curso}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, curso: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <select
                        value={nuevaMesa.tipo}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, tipo: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      >
                        <option value="Regular">Regular</option>
                        <option value="Previa">Previa</option>
                        <option value="Libre">Libre</option>
                      </select>
                      <input
                        type="date"
                        value={nuevaMesa.fecha}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, fecha: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Hora (ej: 09:00 hs)"
                        value={nuevaMesa.hora}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, hora: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                      <input
                        type="text"
                        placeholder="Aula / Taller"
                        value={nuevaMesa.aula}
                        onChange={(e) => setNuevaMesa({ ...nuevaMesa, aula: e.target.value })}
                        className="px-3 py-2 border rounded-lg text-xs bg-slate-50"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition cursor-pointer">
                        Crear Mesa de Examen
                      </button>
                    </div>
                  </form>

                  <div className="space-y-3">
                    {mesasExamen.length > 0 ? (
                      mesasExamen.map(mesa => (
                        <div key={mesa.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                          <div className="space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-bold text-slate-800 text-base">{mesa.materiaNombre}</h3>
                              <span className="text-xs text-slate-500">({mesa.curso})</span>
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                                mesa.tipo === 'Regular'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : mesa.tipo === 'Previa'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}>
                                {mesa.tipo}
                              </span>
                              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                Docente: {mesa.estadoDocente || 'Pendiente'}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                              <span>📅 {mesa.fecha}</span>
                              <span>🕒 {mesa.hora}</span>
                              <span>📍 {mesa.aula}</span>
                              <span>👥 {(mesa.inscriptos || []).length} inscriptos</span>
                            </div>
                          </div>

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setModalInscriptos({ abierto: true, mesa })}
                              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-slate-200 cursor-pointer"
                            >
                              Ver Inscriptos
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDescargarActaMesaPDF(mesa)}
                              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl cursor-pointer"
                            >
                              📄 Acta PDF
                            </button>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay mesas de examen convocadas.
                      </div>
                    )}
                  </div>

                  {modalInscriptos.abierto && (
                    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                      <div className="bg-white w-full max-w-lg rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
                        <div className="flex justify-between items-center border-b pb-3">
                          <div>
                            <h2 className="text-base font-bold text-slate-800">Inscriptos en Mesa</h2>
                            <p className="text-xs text-slate-500">
                              {modalInscriptos.mesa?.materiaNombre} ({modalInscriptos.mesa?.curso}) - {modalInscriptos.mesa?.tipo}
                            </p>
                          </div>
                          <button type="button" onClick={() => setModalInscriptos({ abierto: false, mesa: null })} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
                        </div>

                        <div className="max-h-60 overflow-y-auto divide-y text-xs">
                          {(modalInscriptos.mesa?.inscriptos || []).length > 0 ? (
                            modalInscriptos.mesa.inscriptos.map(i => (
                              <div key={i.id} className="py-2.5 flex justify-between items-center">
                                <div>
                                  <p className="font-bold text-slate-800">{i.nombre}</p>
                                  <p className="text-[11px] text-slate-400">DNI: {i.dni}</p>
                                </div>
                                <span className="px-2.5 py-1 bg-slate-100 border text-slate-600 rounded-lg text-[10px] font-bold">
                                  {i.condicion || modalInscriptos.mesa?.tipo}
                                </span>
                              </div>
                            ))
                          ) : (
                            <p className="py-6 text-center text-slate-400">Sin alumnos inscriptos todavía.</p>
                          )}
                        </div>

                        <div className="flex justify-end border-t pt-3">
                          <button
                            type="button"
                            onClick={() => setModalInscriptos({ abierto: false, mesa: null })}
                            className="px-4 py-2 bg-slate-800 text-white font-bold text-xs rounded-xl cursor-pointer"
                          >
                            Cerrar
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}