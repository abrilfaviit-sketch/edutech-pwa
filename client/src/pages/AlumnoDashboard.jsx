import { useState, useEffect, useCallback, useRef } from 'react';
import jsPDF from 'jspdf';
import api from '../services/api';
import ModalEntrega from '../components/ModalEntrega';
import {
  CheckCircle,
  BookOpen,
  LogOut,
  Loader2,
  Clock,
  AlertCircle,
  Upload
} from 'lucide-react';

export default function AlumnoDashboard({ usuario, onLogout, onCerrarSesion }) {
  const diasSemana = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
  const STORAGE_CACHE_KEY = 'ls_alumno_cache';
  const STORAGE_SYNC_KEY = 'ls_pending_sync_alumno';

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
  const [materias, setMaterias] = useState([]);
  const [tareas, setTareas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const notificacionTimerRef = useRef(null);

  //Estados de selección y nav
  const [diaSeleccionado, setDiaSeleccionado] = useState('Lunes');
  const [activeTab, setActiveTab] = useState('inicio');
  const [trimestre, setTrimestre] = useState('1° Trimestre');
  const [materiaFiltro, setMateriaFiltro] = useState('Todas');
  const [filtroTexto, setFiltroTexto] = useState('');
  const [mensajeExito, setMensajeExito] = useState('');

  // colecciones de supabase
  const [calificaciones, setCalificaciones] = useState([]);
  const [inasistencias, setInasistencias] = useState([]);
  const [materialEstudio, setMaterialEstudio] = useState([]);
  const [mesasExamen, setMesasExamen] = useState([]);

  //estados del form
  const [tareaSeleccionada, setTareaSeleccionada] = useState(null);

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
  };

  const parsearFechaLimite = (fechaTexto) => {
    if (!fechaTexto || fechaTexto === 'Sin fecha límite') return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(fechaTexto)) {
      const [anio, mes, dia] = fechaTexto.split('-').map(Number);
      return new Date(anio, mes - 1, dia, 23, 59, 59, 999);
    }
    const parsed = new Date(fechaTexto);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };

  const esTareaEntregada = (estado) => {
    return ['entregado', 'Entregado', 'Entregado a tiempo', 'Fuera de término'].includes(estado);
  };

  const cargarDatosDashboard = useCallback(async () => {
    try {
      setCargando(true);
      const [resDashboard, resMaterias, resTareas] = await Promise.allSettled([
        api.get('/alumno/dashboard-completo'),
        api.get('/materias'),
        api.get('/tareas')
      ]);

      const dataDash = resDashboard.status === 'fulfilled' ? resDashboard.value?.data : null;
      const listaMaterias = dataDash?.materias || (resMaterias.status === 'fulfilled' ? resMaterias.value?.data : []) || [];
      const listaTareas = dataDash?.tareas || (resTareas.status === 'fulfilled' ? resTareas.value?.data : []) || [];

      if (
        resDashboard.status === 'rejected' &&
        resMaterias.status === 'rejected' &&
        resTareas.status === 'rejected'
      ) {
        throw new Error('Sin conexión con el servidor');
      }

      const dataCompleta = {
        materias: listaMaterias,
        tareas: listaTareas,
        calificaciones: dataDash?.calificaciones || [],
        inasistencias: dataDash?.inasistencias || [],
        materialEstudio: dataDash?.materialEstudio || [],
        mesasExamen: dataDash?.mesasExamen || []
      };

      setMaterias(dataCompleta.materias);
      setTareas(dataCompleta.tareas);
      setCalificaciones(dataCompleta.calificaciones);
      setInasistencias(dataCompleta.inasistencias);
      setMaterialEstudio(dataCompleta.materialEstudio);
      setMesasExamen(dataCompleta.mesasExamen);

      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(dataCompleta));
    } catch {
      const cache = leerStorage(STORAGE_CACHE_KEY, null);
      if (cache) {
        setMaterias(cache.materias || []);
        setTareas(cache.tareas || []);
        setCalificaciones(cache.calificaciones || []);
        setInasistencias(cache.inasistencias || []);
        setMaterialEstudio(cache.materialEstudio || []);
        setMesasExamen(cache.mesasExamen || []);
      }
      mostrarNotificacion('Servidor no disponible. Funcionando en modo local.');
    } finally {
      setCargando(false);
    }
  }, [mostrarNotificacion]);

  const sincronizarPendientesConSupabase = useCallback(async () => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    if (!Array.isArray(pendientes) || pendientes.length === 0) return;

    const errores = [];

    for (const item of pendientes) {
      try {
        await api.post(`/alumno/sync/${item.tipo}`, item.payload);
      } catch {
        errores.push(item);
      }
    }

    if (errores.length === 0) {
      localStorage.removeItem(STORAGE_SYNC_KEY);
      mostrarNotificacion('¡Todos los datos offline se sincronizaron con Supabase!');
      cargarDatosDashboard();
    } else {
      localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(errores));
    }
  }, [cargarDatosDashboard, mostrarNotificacion]);

  //efectos
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      mostrarNotificacion('Conexión reestablecida. Sincronizando datos pendientes...');
      sincronizarPendientesConSupabase();
    };

    const handleOffline = () => {
      setIsOnline(false);
      mostrarNotificacion('Modo Offline: Mostrando información guardada localmente.');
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
    cargarDatosDashboard();
  }, [cargarDatosDashboard]);

  // operaciones y eventos
  const clasesDelDia = materias.filter(m => Array.isArray(m.dias) && m.dias.includes(diaSeleccionado));

  const faltasTeoria = parseFloat(
    inasistencias
      .filter(f => (f.tipo || 'Teoría') === 'Teoría' && !f.justificada)
      .reduce((acc, f) => acc + (parseFloat(f.valor) || 1), 0)
      .toFixed(2)
  );

  const faltasTaller = parseFloat(
    inasistencias
      .filter(f => f.tipo === 'Taller' && !f.justificada)
      .reduce((acc, f) => acc + (parseFloat(f.valor) || 0.5), 0)
      .toFixed(2)
  );

  const totalFaltas = parseFloat((faltasTeoria + faltasTaller).toFixed(2));
  const libreEnTaller = Boolean(datosUsuario?.libreTaller) || faltasTaller > 7.5;

  const promedioGeneral = calificaciones.length > 0
    ? parseFloat((calificaciones.reduce((acc, c) => acc + (parseFloat(c.promedio) || 0), 0) / calificaciones.length).toFixed(2))
    : 0;

  const tareasOrdenadas = [...tareas].sort((a, b) => {
    const fa = parsearFechaLimite(a.fechaEntrega || a.fecha_vencimiento);
    const fb = parsearFechaLimite(b.fechaEntrega || b.fecha_vencimiento);
    if (!fa && !fb) return 0;
    if (!fa) return 1;
    if (!fb) return -1;
    return fa.getTime() - fb.getTime();
  });

  const tareasPendientes = tareasOrdenadas.filter(t => !esTareaEntregada(t.estado));
  const tareasEntregadas = tareas.filter(t => esTareaEntregada(t.estado));
  const porcentajeTareas = tareas.length > 0 ? Math.round((tareasEntregadas.length / tareas.length) * 100) : 0;

  const calcularEstadoAcademico = () => {
    if (faltasTeoria > 15 || libreEnTaller) return 'Libre';
    if (tareasPendientes.length > 0 || promedioGeneral < 6) return 'Regular';
    return 'Promocionado';
  };

  const estadoAcademico = calcularEstadoAcademico();

  const handleGuardarEntrega = (datosEntrega) => {
    if (!datosEntrega) return;

    const fechaVenc = tareaSeleccionada?.fechaEntrega || tareaSeleccionada?.fecha_vencimiento;
    const limite = parsearFechaLimite(fechaVenc);
    const estadoCalculado = datosEntrega.estado || (limite && new Date() > limite ? 'Fuera de término' : 'Entregado a tiempo');

    setTareas((prevTareas) => {
      const actualizadas = prevTareas.map((t) =>
        String(t.id) === String(datosEntrega.tareaId)
          ? { ...t, estado: estadoCalculado, archivoEntregado: datosEntrega.archivoNombre || t.archivoEntregado }
          : t
      );

      const cache = leerStorage(STORAGE_CACHE_KEY, null);
      if (cache) {
        localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({ ...cache, tareas: actualizadas }));
      }

      return actualizadas;
    });

    setTareaSeleccionada(null);
    mostrarNotificacion('¡Trabajo entregado con éxito!');
  };

  const handleInscribirMesa = async (mesa) => {
    if (mesa.inscripto) return;

    if (mesa.estadoInscripcion === 'Cerrada') {
      mostrarNotificacion('La inscripción para esta mesa se encuentra cerrada.');
      return;
    }
    if (estadoAcademico === 'Libre' && mesa.tipo === 'Regular') {
      mostrarNotificacion('No habilitado: superaste el límite de inasistencias para mesa regular.');
      return;
    }
    if (mesa.habilitado === false) {
      mostrarNotificacion('No habilitado: no cumplís las correlativas o condiciones de regularidad.');
      return;
    }

    const payload = { mesaId: mesa.id, alumnoId: datosUsuario?.id };
    setMesasExamen(prev => prev.map(m => m.id === mesa.id ? { ...m, inscripto: true } : m));

    if (!isOnline) {
      guardarEnColaOffline('inscripcion-mesa', payload);
      mostrarNotificacion('Inscripción guardada localmente (Pendiente de Sync).');
      return;
    }

    try {
      await api.post('/alumno/mesas/inscribir', payload);
      mostrarNotificacion(`¡Inscripción confirmada para ${mesa.materiaNombre}!`);
    } catch {
      guardarEnColaOffline('inscripcion-mesa', payload);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const tieneTrimestres = calificaciones.some(c => Boolean(c.trimestre));
  const calificacionesFiltradas = tieneTrimestres
    ? calificaciones.filter(c => c.trimestre === trimestre)
    : calificaciones;

  const handleDescargarBoletinPDF = () => {
    const doc = new jsPDF();

    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, 210, 30, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text('BOLETÍN DIGITAL DE CALIFICACIONES', 15, 18);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Ciclo Lectivo 2026', 165, 18);

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('DATOS DEL ESTUDIANTE', 15, 42);

    doc.setLineWidth(0.5);
    doc.setDrawColor(226, 232, 240);
    doc.line(15, 45, 195, 45);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Alumno: ${datosUsuario?.nombre || 'Matías'}`, 15, 54);
    doc.text(`Curso / División: ${datosUsuario?.curso || '5° Año - División A'}`, 15, 61);
    doc.text(`Legajo: ${datosUsuario?.legajo || 'AL-2026-0047'}`, 15, 68);
    doc.text(`Promedio General: ${promedioGeneral}`, 130, 54);
    doc.text(`Inasistencias Totales: ${totalFaltas}`, 130, 61);
    doc.text(`Condición General: ${estadoAcademico}`, 130, 68);

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(`CALIFICACIONES (${trimestre})`, 15, 84);
    doc.line(15, 87, 195, 87);

    let y = 96;
    doc.setFontSize(9);
    doc.text('Materia', 15, y);
    doc.text('Ex. 1', 100, y);
    doc.text('Ex. 2', 120, y);
    doc.text('TP', 140, y);
    doc.text('Prom.', 160, y);
    doc.text('Estado', 180, y);

    y += 7;
    doc.setFont('helvetica', 'normal');

    if (calificacionesFiltradas.length === 0) {
      doc.text('Sin calificaciones registradas para este período.', 15, y);
    } else {
      calificacionesFiltradas.forEach(c => {
        if (y > 268) {
          doc.addPage();
          y = 20;
        }
        const prom = parseFloat(c.promedio) || 0;
        doc.text(String(c.materia || '').substring(0, 40), 15, y);
        doc.text(String(c.examen1 ?? '-'), 100, y);
        doc.text(String(c.examen2 ?? '-'), 120, y);
        doc.text(String(c.tp ?? '-'), 140, y);
        doc.text(String(c.promedio ?? '-'), 160, y);
        doc.text(String(c.estado || (prom >= 6 ? 'Promocionado' : 'Regular')), 180, y);
        y += 8;
      });
    }

    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Escuela Técnica N° 12 "Ing. José B. González" - Documento generado desde EduTech PWA.', 15, 282);

    doc.save(`Boletin_${(datosUsuario?.nombre || 'Alumno').replace(/ /g, '_')}_${trimestre.replace(/ /g, '_')}.pdf`);
  };

  const tareasFiltradas = tareasOrdenadas.filter(t => {
    const nombreMat = t.materia || t.materiaNombre || '';
    const coincideMateria = materiaFiltro === 'Todas' || nombreMat === materiaFiltro;
    const coincideTexto = (t.titulo || '').toLowerCase().includes(filtroTexto.toLowerCase());
    return coincideMateria && coincideTexto;
  });

  const materialFiltrado = materialEstudio.filter(m => {
    const nombreMat = m.materia || m.materiaNombre || '';
    const coincideMateria = materiaFiltro === 'Todas' || nombreMat === materiaFiltro;
    const coincideTexto = (m.titulo || '').toLowerCase().includes(filtroTexto.toLowerCase());
    return coincideMateria && coincideTexto;
  });

  return (
    <div className="h-screen overflow-hidden bg-gray-100 flex flex-col notranslate" translate="no">
      {/* Header */}
      <header className="bg-white border-b px-6 py-3 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 text-white p-2 rounded-xl">
            <BookOpen size={18} />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-slate-800 font-semibold text-sm">
              Rol: <strong className="text-indigo-600">Estudiante</strong>
            </span>
            <span className="text-xs bg-slate-100 text-slate-600 px-3 py-1 rounded-lg border font-medium">
              Alumno: {datosUsuario?.nombre || 'Matías'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-3">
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
        {/* Sidebar Lateral */}
        <aside className="w-64 shrink-0 bg-slate-900 text-slate-300 p-4 flex flex-col justify-between h-full overflow-y-auto">
          <div className="space-y-6">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Estado Académico</p>
              <div className="p-3 bg-slate-800 border border-slate-700 rounded-xl space-y-1">
                <span className="text-[11px] text-slate-400 block">{datosUsuario?.curso || '5° Año - División A'}</span>
                <span className={`inline-block text-xs font-bold px-2.5 py-0.5 rounded-full ${
                  estadoAcademico === 'Promocionado'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : estadoAcademico === 'Regular'
                    ? 'bg-indigo-500/20 text-indigo-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}>
                  Condición: {estadoAcademico}
                </span>
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Mi Cursada</p>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('inicio')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'inicio' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Inicio
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('misDatos')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'misDatos' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                   ◎  Mis Datos
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('materias')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'materias' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Materias
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tareas')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'tareas' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Tareas y Trabajos
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('faltas')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'faltas' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Faltas
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('material')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'material' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Material de Estudio
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('profesores')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'profesores' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Profesores
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('mesasExamen')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'mesasExamen' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Mesas de Examen
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('recordAcademico')}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm font-medium transition ${activeTab === 'recordAcademico' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800'}`}
                >
                  ◎ Récord Académico
                </button>
              </nav>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSalir}
            className="w-full py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-sm transition mt-6 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut size={16} />
            Cerrar Sesión
          </button>
        </aside>

        {/* ÁREA DE CONTENIDO */}
        <main className="flex-1 h-full overflow-y-auto p-8 relative">
          {mensajeExito && (
            <div key="toast-exito" className="fixed top-5 right-5 bg-emerald-600 text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-bounce z-50">
              <CheckCircle size={18} />
              <span className="text-sm font-semibold">{mensajeExito}</span>
            </div>
          )}

          {cargando ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-500">
              <Loader2 className="animate-spin text-indigo-600" size={32} />
              <p className="text-sm font-medium">Cargando información desde Supabase...</p>
            </div>
          ) : (
            <>
              {activeTab === 'inicio' && (
                /* PESTAÑA: INICIO */
                <div className="space-y-6">
                  <div className="border-b border-slate-200 pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Hola, {datosUsuario?.nombre || 'Matías'}</h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {datosUsuario?.curso || '5° Año - División A'} • Legajo {datosUsuario?.legajo || 'AL-2026-0047'}
                    </p>
                  </div>

                  <div className="bg-indigo-900 text-white p-6 rounded-2xl shadow-sm space-y-1">
                    <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">Escuela Técnica</span>
                    <h2 className="text-xl font-bold">Escuela Técnica N° 12 "Ing. José B. González"</h2>
                    <p className="text-xs text-indigo-200">Av. del Libertador 8250, Buenos Aires</p>
                  </div>

                  {/* Tarjetas de Métricas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Mis Materias</p>
                        <p className="text-2xl font-bold text-slate-800 mt-1">{materias.length}</p>
                      </div>
                      <span className="text-2xl p-3 bg-indigo-50 text-indigo-600 rounded-xl">📘</span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Promedio General</p>
                        <p className="text-2xl font-bold text-slate-800 mt-1">{promedioGeneral}</p>
                      </div>
                      <span className="text-2xl p-3 bg-emerald-50 text-emerald-600 rounded-xl">📈</span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Tareas Pendientes</p>
                        <p className="text-2xl font-bold text-slate-800 mt-1">{tareasPendientes.length}</p>
                      </div>
                      <span className="text-2xl p-3 bg-amber-50 text-amber-600 rounded-xl">⏳</span>
                    </div>

                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Faltas Acumuladas</p>
                        <p className="text-2xl font-bold text-slate-800 mt-1">{totalFaltas}</p>
                      </div>
                      <span className="text-2xl p-3 bg-rose-50 text-rose-600 rounded-xl">📅</span>
                    </div>
                  </div>

                  {/* Progreso de entregas */}
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold text-slate-800 text-sm">Progreso en Entrega de Trabajos Prácticos</span>
                      <span className="font-extrabold text-indigo-600 text-base">{porcentajeTareas}%</span>
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-3 overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full transition-all duration-500" style={{ width: `${porcentajeTareas}%` }}></div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Entregaste <strong>{tareasEntregadas.length}</strong> de <strong>{tareas.length}</strong> trabajos asignados.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Clases de Hoy */}
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                        <h3 className="font-bold text-slate-800 text-base">🕒 Clases del Día</h3>
                        <div className="flex gap-1">
                          {diasSemana.map(dia => (
                            <button
                              key={dia}
                              type="button"
                              onClick={() => setDiaSeleccionado(dia)}
                              className={`px-2 py-1 text-[10px] font-bold rounded-md transition ${
                                diaSeleccionado === dia ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                              }`}
                            >
                              {dia.substring(0, 3)}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-3">
                        {clasesDelDia.length > 0 ? (
                          clasesDelDia.map(m => (
                            <div key={m.id} className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 flex justify-between items-center">
                              <div>
                                <p className="font-bold text-slate-800 text-xs">{m.nombre}</p>
                                <p className="text-[11px] text-slate-500">Prof. {m.docente || m.profesor || 'Profesor asignado'} • {m.tipo || 'Teoría'}</p>
                              </div>
                              <div className="text-right">
                                <span className="text-[11px] font-bold text-indigo-600 block">{m.horario || 'Horario escolar'}</span>
                                <span className="text-[10px] text-slate-400">{m.aula || 'Aula'}</span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-slate-400 text-center py-4">No hay clases registradas para el día {diaSeleccionado}.</p>
                        )}
                      </div>
                    </div>

                    {/* Próximas Tareas */}
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                        <h3 className="font-bold text-slate-800 text-base">📋 Próximas Tareas</h3>
                        <button type="button" onClick={() => setActiveTab('tareas')} className="text-xs font-bold text-indigo-600 hover:underline">
                          Ver todas →
                        </button>
                      </div>

                      <div className="space-y-3">
                        {tareasPendientes.length > 0 ? (
                          tareasPendientes.slice(0, 4).map(t => (
                            <div key={t.id} className="p-3.5 bg-amber-50/50 rounded-xl border border-amber-200 flex justify-between items-center gap-3">
                              <div>
                                <p className="font-bold text-slate-800 text-xs">{t.titulo}</p>
                                <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                  <AlertCircle size={11} /> Vence: {t.fechaEntrega || t.fecha_vencimiento || 'Sin fecha'}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setTareaSeleccionada(t)}
                                className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold rounded-lg shrink-0 cursor-pointer"
                              >
                                <Upload size={12} /> Subir
                              </button>
                            </div>
                          ))
                        ) : (
                          <p className="text-xs text-slate-400 text-center py-4">¡No tenés entregas pendientes!</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Últimas Calificaciones */}
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                    <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                      <h3 className="font-bold text-slate-800 text-base">📝 Últimas Calificaciones</h3>
                      <button type="button" onClick={() => setActiveTab('recordAcademico')} className="text-xs font-bold text-indigo-600 hover:underline">
                        Ver boletín completo →
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {calificaciones.length > 0 ? (
                        calificaciones.slice(0, 3).map((c, idx) => {
                          const prom = parseFloat(c.promedio) || 0;
                          return (
                            <div key={c.id || idx} className="p-4 rounded-xl border border-slate-100 bg-slate-50 flex justify-between items-center">
                              <div>
                                <p className="font-bold text-slate-800 text-xs">{c.materia}</p>
                                <p className="text-[11px] text-slate-500">{c.profesor || 'Docente'}</p>
                              </div>
                              <span className={`text-base font-extrabold px-3 py-1 rounded-lg ${
                                prom >= 6 ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                              }`}>
                                {c.promedio ?? '-'}
                              </span>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-400 col-span-3 text-center py-4">Sin calificaciones cargadas todavía.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'misDatos' && (
                /* PESTAÑA: MIS DATOS */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Mis Datos y Escuela</h1>
                    <p className="text-xs text-slate-500 mt-1">Información personal del legajo e institución educativa.</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <div className="flex items-center gap-2 text-slate-800 font-bold border-b border-slate-100 pb-3">
                        <span className="text-indigo-600 text-lg"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>
                        <h2>Datos Personales</h2>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">Nombre completo</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.nombre || 'Matías'}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">DNI</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.dni || '45.890.123'}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">Legajo</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.legajo || 'AL-2026-0047'}</span>
                        </div>
                        <div className="flex justify-between items-center py-1">
                          <span className="text-slate-500 font-medium">Email Institucional</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.email || 'alumno@et12.edu.ar'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                      <div className="flex items-center gap-2 text-slate-800 font-bold border-b border-slate-100 pb-3">
                        <span className="text-indigo-600 text-lg"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></svg></span>
                        <h2>Datos de la Escuela</h2>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">Institución</span>
                          <span className="text-slate-800 font-bold text-right">Escuela Técnica N° 12 "Ing. José B. González"</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">Curso / División</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.curso || '5° Año - División A'}</span>
                        </div>
                        <div className="flex justify-between items-center py-1 border-b border-slate-50">
                          <span className="text-slate-500 font-medium">Especialidad</span>
                          <span className="text-slate-800 font-bold">{datosUsuario?.especialidad || 'Técnico en Programación'}</span>
                        </div>
                        <div className="flex justify-between items-center py-1">
                          <span className="text-slate-500 font-medium">Dirección</span>
                          <span className="text-slate-800 font-bold">Av. del Libertador 8250, Buenos Aires</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'materias' && (
                /* PESTAÑA: MATERIAS */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Mis Materias</h1>
                    <p className="text-xs text-slate-500 mt-1">Espacios curriculares teóricos y talleres técnico-profesionales del ciclo lectivo.</p>
                  </div>

                  {materias.length === 0 ? (
                    <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                      No estás inscripto en ninguna materia aún.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {materias.map((m) => (
                        <div key={m.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3 hover:border-indigo-300 transition">
                          <div className="flex justify-between items-start gap-2">
                            <h3 className="font-bold text-slate-800 text-sm">{m.nombre}</h3>
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                              m.tipo === 'Taller' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}>
                              {m.tipo || 'Activa'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 space-y-1">
                            <p>Docente: <strong>{m.docente || m.profesor || 'Profesor asignado'}</strong></p>
                            {m.curso && <p>Curso: <strong>{m.curso}</strong> • Turno: <strong>{m.turno || 'Escolar'}</strong></p>}
                            <p>Días: <strong>{(m.dias || []).join(', ') || 'A confirmar'}</strong></p>
                            <p>Carga horaria: <strong>{m.horasSemanales || 4} hs semanales</strong></p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'tareas' && (
                /* PESTAÑA: TAREAS Y TRABAJOS */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Tareas y Trabajos Prácticos</h1>
                    <p className="text-xs text-slate-500 mt-1">Descargá las consignas, subí tus resoluciones y consultá tus devoluciones.</p>
                  </div>

                  <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      placeholder="Buscar trabajo por título..."
                      value={filtroTexto}
                      onChange={(e) => setFiltroTexto(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 focus:outline-none focus:border-indigo-500"
                    />
                    <select
                      value={materiaFiltro}
                      onChange={(e) => setMateriaFiltro(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 font-medium"
                    >
                      <option value="Todas">Todas las materias</option>
                      {materias.map(m => (
                        <option key={m.id} value={m.nombre}>{m.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-4">
                    {tareasFiltradas.length > 0 ? (
                      tareasFiltradas.map((t) => {
                        const estaEntregado = esTareaEntregada(t.estado);

                        return (
                          <div key={t.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
                            <div className="flex flex-col sm:flex-row justify-between items-start gap-2">
                              <div>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h3 className="font-bold text-slate-800 text-base">{t.titulo}</h3>
                                  {estaEntregado ? (
                                    <span key={`badge-entregado-${t.id}`} className="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-700 px-2.5 py-0.5 rounded-full">
                                      <CheckCircle size={12} /> {t.estado === 'entregado' ? 'Entregado' : t.estado}
                                    </span>
                                  ) : (
                                    <span key={`badge-pendiente-${t.id}`} className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-700 px-2.5 py-0.5 rounded-full">
                                      <Clock size={12} /> Pendiente
                                    </span>
                                  )}
                                </div>
                                {(t.materia || t.materiaNombre) && (
                                  <span className="text-xs text-indigo-600 font-semibold">{t.materia || t.materiaNombre}</span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 flex items-center gap-1 bg-slate-100 px-2.5 py-1 rounded-full">
                                <AlertCircle size={12} /> Vence el: {t.fechaEntrega || t.fecha_vencimiento || 'Sin fecha'}
                              </p>
                            </div>

                            {t.consigna && <p className="text-xs text-slate-600">{t.consigna}</p>}

                            <div className="flex flex-wrap justify-between items-center pt-3 border-t border-slate-100 gap-3">
                              <div className="flex items-center gap-4 text-xs">
                                {t.archivoConsigna && (
                                  <a
                                    href={t.urlConsigna || '#'}
                                    download={t.archivoConsigna}
                                    onClick={(e) => {
                                      if (!t.urlConsigna) {
                                        e.preventDefault();
                                        mostrarNotificacion(`Archivo "${t.archivoConsigna}" disponible en caché local.`);
                                      }
                                    }}
                                    className="text-indigo-600 font-semibold hover:underline"
                                  >
                                    📄 Consigna: {t.archivoConsigna}
                                  </a>
                                )}
                                {t.nota !== undefined && t.nota !== null && (
                                  <span className="bg-emerald-50 text-emerald-700 px-2.5 py-1 rounded-md font-bold">
                                    Nota: {t.nota} {t.devolucion ? `(${t.devolucion})` : ''}
                                  </span>
                                )}
                              </div>

                              {estaEntregado ? (
                                <button
                                  key={`btn-entregado-${t.id}`}
                                  type="button"
                                  disabled
                                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-600 border border-emerald-200 cursor-not-allowed opacity-90"
                                >
                                  <CheckCircle size={14} /> Tarea Entregada
                                </button>
                              ) : (
                                <button
                                  key={`btn-pendiente-${t.id}`}
                                  type="button"
                                  onClick={() => setTareaSeleccionada(t)}
                                  className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20 cursor-pointer transition-all"
                                >
                                  <Upload size={14} /> Subir Trabajo
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay tareas asignadas por el momento.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'faltas' && (
                /* PESTAÑA: FALTAS */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Control de Inasistencias</h1>
                    <p className="text-xs text-slate-500 mt-1">Detalle diferenciado de asistencias en clases teóricas y talleres técnico-profesionales.</p>
                  </div>

                  {(faltasTeoria > 15 || libreEnTaller) && (
                    <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs font-medium flex items-center gap-2">
                      <AlertCircle size={16} />
                      <span><strong>Condición Libre por presencialidad:</strong> Superaste el límite permitido en {libreEnTaller ? 'Taller' : 'Teoría'}. Acercate a preceptoría para regularizar tu situación.</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">Faltas Teoría (Límite 15)</p>
                      <p className={`text-2xl font-bold mt-1 ${faltasTeoria > 15 ? 'text-rose-600' : 'text-slate-800'}`}>{faltasTeoria}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">Faltas Taller (Medias faltas)</p>
                      <p className={`text-2xl font-bold mt-1 ${libreEnTaller ? 'text-rose-600' : 'text-slate-800'}`}>{faltasTaller}</p>
                    </div>
                    <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">Total Computado</p>
                      <p className="text-2xl font-bold text-indigo-600 mt-1">{totalFaltas}</p>
                    </div>
                  </div>

                  <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                        <tr>
                          <th className="p-4">Fecha</th>
                          <th className="p-4">Materia / Espacio</th>
                          <th className="p-4 text-center">Tipo</th>
                          <th className="p-4 text-center">Cómputo</th>
                          <th className="p-4 text-center">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {inasistencias.length > 0 ? (
                          inasistencias.map((f, idx) => (
                            <tr key={f.id || idx} className="hover:bg-slate-50">
                              <td className="p-4 font-medium text-slate-800">{f.fecha}</td>
                              <td className="p-4 text-xs">{f.materia || 'Parte Diario General'}</td>
                              <td className="p-4 text-center text-xs">{f.tipo || 'Teoría'}</td>
                              <td className="p-4 text-center font-bold">{f.valor ?? 1}</td>
                              <td className="p-4 text-center">
                                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                  f.justificada ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                                }`}>
                                  {f.justificada ? 'Justificada' : 'Injustificada'}
                                </span>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan="5" className="p-6 text-center text-xs text-slate-400">No registrás inasistencias en el ciclo lectivo.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeTab === 'material' && (
                /* PESTAÑA: MATERIAL DE ESTUDIO */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Material de Estudio</h1>
                    <p className="text-xs text-slate-500 mt-1">Apuntes, guías de taller y recursos digitales compartidos por tus docentes.</p>
                  </div>

                  <div className="bg-white p-4 rounded-xl border shadow-sm flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      placeholder="Buscar apunte o guía..."
                      value={filtroTexto}
                      onChange={(e) => setFiltroTexto(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 focus:outline-none focus:border-indigo-500"
                    />
                    <select
                      value={materiaFiltro}
                      onChange={(e) => setMateriaFiltro(e.target.value)}
                      className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 font-medium"
                    >
                      <option value="Todas">Todas las materias</option>
                      {materias.map(m => (
                        <option key={m.id} value={m.nombre}>{m.nombre}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {materialFiltrado.length > 0 ? (
                      materialFiltrado.map(mat => (
                        <div key={mat.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex justify-between items-center gap-4">
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md">{mat.materia || mat.materiaNombre}</span>
                            <h3 className="font-bold text-slate-800 text-sm">{mat.titulo}</h3>
                            <p className="text-xs text-slate-500">{mat.descripcion || 'Recurso didáctico PDF'}</p>
                          </div>
                          <a
                            href={mat.url || '#'}
                            download={mat.archivoNombre || 'Material.pdf'}
                            onClick={(e) => {
                              if (!mat.url) {
                                e.preventDefault();
                                mostrarNotificacion(`Material "${mat.titulo}" disponible en caché local.`);
                              }
                            }}
                            className="px-3.5 py-2 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl shrink-0"
                          >
                            📥 Descargar
                          </a>
                        </div>
                      ))
                    ) : (
                      <div className="col-span-2 bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay material de estudio disponible para los filtros actuales.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'profesores' && (
                /* PESTAÑA: PROFESORES */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Cuerpo Docente</h1>
                    <p className="text-xs text-slate-500 mt-1">Contacto de los profesores asignados a tus materias y talleres.</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {materias.length > 0 ? (
                      materias.map(m => (
                        <div key={m.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-2">
                          <h3 className="font-bold text-slate-800 text-sm">{m.docente || m.profesor || 'Profesor asignado'}</h3>
                          <p className="text-xs font-semibold text-indigo-600">{m.nombre}</p>
                          <p className="text-xs text-slate-500">Email: {m.profesorEmail || 'docente@et12.edu.ar'}</p>
                          <p className="text-[11px] text-slate-400">Horario: {(m.dias || []).join(', ') || 'Por definir'} • {m.horario || 'Turno escolar'}</p>
                        </div>
                      ))
                    ) : (
                      <div className="col-span-3 bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        Sin profesores vinculados por el momento.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'mesasExamen' && (
                /* PESTAÑA: MESAS DE EXAMEN */
                <div className="space-y-6">
                  <div className="border-b pb-3">
                    <h1 className="text-2xl font-bold text-slate-800">Mesas de Examen</h1>
                    <p className="text-xs text-slate-500 mt-1">Llamados disponibles e inscripción previa validación de regularidad.</p>
                  </div>

                  <div className="space-y-3">
                    {mesasExamen.length > 0 ? (
                      mesasExamen.map(mesa => {
                        const bloqueadaRegular = estadoAcademico === 'Libre' && mesa.tipo === 'Regular';
                        const cerrada = mesa.estadoInscripcion === 'Cerrada';
                        const noHabilitado = mesa.habilitado === false || bloqueadaRegular;

                        return (
                          <div key={mesa.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-bold text-slate-800 text-base">{mesa.materiaNombre}</h3>
                                <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                                  mesa.tipo === 'Regular'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : mesa.tipo === 'Previa'
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}>
                                  {mesa.tipo}
                                </span>
                                {noHabilitado && !mesa.inscripto && (
                                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                                    No habilitado
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                                <span>📅 {mesa.fecha}</span>
                                <span>🕒 {mesa.hora}</span>
                                <span>📍 {mesa.aula}</span>
                              </div>
                            </div>

                            {mesa.inscripto ? (
                              <span className="px-4 py-2 bg-emerald-100 text-emerald-800 font-bold text-xs rounded-xl border border-emerald-200">
                                ✓ Inscripto
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={cerrada}
                                onClick={() => handleInscribirMesa(mesa)}
                                className={`px-4 py-2 font-bold text-xs rounded-xl transition ${
                                  cerrada
                                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                    : noHabilitado
                                    ? 'bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-200'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
                                }`}
                              >
                                {cerrada ? 'Inscripción Cerrada' : 'Inscribirse'}
                              </button>
                            )}
                          </div>
                        );
                      })
                    ) : (
                      <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                        No hay llamados a mesas de examen abiertos para tu curso.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'recordAcademico' && (
                /* PESTAÑA: RÉCORD ACADÉMICO Y BOLETÍN */
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b pb-3">
                    <div>
                      <h1 className="text-2xl font-bold text-slate-800">Boletín Digital y Récord Académico</h1>
                      <p className="text-xs text-slate-500 mt-1">Historial analítico de calificaciones y estado final por asignatura.</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleDescargarBoletinPDF}
                      className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl shadow transition cursor-pointer"
                    >
                      📄 Descargar Boletín PDF
                    </button>
                  </div>

                  <div className="bg-white p-4 rounded-xl border shadow-sm flex justify-between items-center">
                    <select value={trimestre} onChange={(e) => setTrimestre(e.target.value)} className="px-3 py-1.5 border rounded-lg text-xs bg-slate-50 font-medium">
                      <option value="1° Trimestre">1° Trimestre</option>
                      <option value="2° Trimestre">2° Trimestre</option>
                      <option value="3° Trimestre">3° Trimestre</option>
                    </select>
                    <span className="text-xs font-bold text-slate-700">Promedio General: <strong className="text-indigo-600">{promedioGeneral}</strong></span>
                  </div>

                  <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                        <tr>
                          <th className="p-4">Asignatura</th>
                          <th className="p-4 text-center">Examen 1</th>
                          <th className="p-4 text-center">Examen 2</th>
                          <th className="p-4 text-center">TP</th>
                          <th className="p-4 text-center">Promedio</th>
                          <th className="p-4 text-center">Condición</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {calificacionesFiltradas.length > 0 ? (
                          calificacionesFiltradas.map((c, idx) => {
                            const prom = parseFloat(c.promedio) || 0;
                            return (
                              <tr key={c.id || idx} className="hover:bg-slate-50">
                                <td className="p-4 font-bold text-slate-800">{c.materia}</td>
                                <td className="p-4 text-center text-xs">{c.examen1 ?? '-'}</td>
                                <td className="p-4 text-center text-xs">{c.examen2 ?? '-'}</td>
                                <td className="p-4 text-center text-xs">{c.tp ?? '-'}</td>
                                <td className="p-4 text-center font-bold text-slate-800">{c.promedio ?? '-'}</td>
                                <td className="p-4 text-center">
                                  <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                    prom >= 6 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {c.estado || (prom >= 6 ? 'Promocionado' : 'Regular')}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan="6" className="p-6 text-center text-xs text-slate-400">Sin calificaciones registradas para {trimestre}.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modal de entrega */}
      {tareaSeleccionada && (
        <ModalEntrega
          key="modal-entrega-component"
          tarea={tareaSeleccionada}
          onClose={() => setTareaSeleccionada(null)}
          onGuardar={handleGuardarEntrega}
        />
      )}
    </div>
  );
}