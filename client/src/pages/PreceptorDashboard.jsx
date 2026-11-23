import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Users,
  CalendarCheck,
  AlertTriangle,
  User,
  Settings,
  LogOut,
  CheckCircle2,
  Search,
  Loader2
} from 'lucide-react';
import api from '../services/api';

const generarIdTemporal = () => new Date().getTime();

export default function PreceptorDashboard({ usuario, onLogout, onCerrarSesion }) {
  const diasSemana = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
  const STORAGE_CACHE_KEY = 'ls_preceptor_cache';
  const STORAGE_SYNC_KEY = 'ls_pending_sync_preceptor';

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
  const [misCursos, setMisCursos] = useState([]);
  const [todosLosCursos, setTodosLosCursos] = useState([]);
  const [alumnos, setAlumnos] = useState([]);
  const [historialSanciones, setHistorialSanciones] = useState([]);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [pendientesSync, setPendientesSync] = useState(() => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    return Array.isArray(pendientes) ? pendientes.length : 0;
  });
  const notificacionTimerRef = useRef(null);

  //Estados de selección y nav
  const [activeTab, setActiveTab] = useState('dashboard');
  const [diaSeleccionado, setDiaSeleccionado] = useState('Lunes');
  const [configurandoCursos, setConfigurandoCursos] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [mensajeExito, setMensajeExito] = useState('');

  //Filtros y toma de asistencia
  const [searchTerm, setSearchTerm] = useState('');
  const [divisionFilter, setDivisionFilter] = useState('Todos');
  const [turnoFilter, setTurnoFilter] = useState('Todos');
  const [cursoAsistencia, setCursoAsistencia] = useState('');
  const [espacioAsistencia, setEspacioAsistencia] = useState('Teoría');
  const [fechaAsistencia, setFechaAsistencia] = useState(() => new Date().toISOString().split('T')[0]);

  // colecciones adicionales
  const [historialInasistencias, setHistorialInasistencias] = useState([]);
  const [notasAlumnos, setNotasAlumnos] = useState([]);
  const [mesasExamen, setMesasExamen] = useState([]);
  const [cronograma, setCronograma] = useState([]);

  //estados del form
  const [sancionAlumnoId, setSancionAlumnoId] = useState('');
  const [sancionTipo, setSancionTipo] = useState('Apercibimiento');
  const [sancionFecha, setSancionFecha] = useState(() => new Date().toISOString().split('T')[0]);
  const [sancionMotivo, setSancionMotivo] = useState('');
  const [modalJustificar, setModalJustificar] = useState({
    abierto: false,
    registro: null,
    observacion: '',
    certificadoNombre: ''
  });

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

  const calcularValorFalta = (estado, espacio) => {
    if (estado === 'Presente') return 0;
    if (espacio === 'Taller') return 0.5;
    if (estado === 'Tardanza' || estado === 'Tarde') return 0.5;
    return 1;
  };

  const guardarEnColaOffline = (tipo, payload) => {
    const pendientes = leerStorage(STORAGE_SYNC_KEY, []);
    const lista = Array.isArray(pendientes) ? pendientes : [];

    if (tipo === 'asistencia') {
      const idx = lista.findIndex(item =>
        item.tipo === 'asistencia' &&
        item.payload?.curso === payload.curso &&
        item.payload?.fecha === payload.fecha &&
        item.payload?.espacio === payload.espacio
      );
      if (idx !== -1) {
        lista[idx] = { tipo, payload, timestamp: new Date().toISOString() };
      } else {
        lista.push({ tipo, payload, timestamp: new Date().toISOString() });
      }
    } else {
      lista.push({ tipo, payload, timestamp: new Date().toISOString() });
    }

    localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(lista));
    setPendientesSync(lista.length);
  };

  const cargarDatosPreceptor = useCallback(async () => {
    try {
      setCargando(true);
      const [resCursos, resAlumnos, resSanciones, resExtra] = await Promise.allSettled([
        api.get('/preceptor/cursos'),
        api.get('/preceptor/alumnos'),
        api.get('/preceptor/sanciones'),
        api.get('/preceptor/dashboard-completo')
      ]);

      if (
        resCursos.status === 'rejected' &&
        resAlumnos.status === 'rejected' &&
        resSanciones.status === 'rejected' &&
        resExtra.status === 'rejected'
      ) {
        throw new Error('Sin conexión con el servidor');
      }

      const dataCursos = resCursos.status === 'fulfilled' ? resCursos.value?.data : {};
      const dataExtra = resExtra.status === 'fulfilled' ? resExtra.value?.data : {};

      const cursosAsignados = dataCursos?.misCursos || dataExtra?.misCursos || [];
      const listaTodosCursos = dataCursos?.todosLosCursos || dataExtra?.todosLosCursos || [];
      const listaAlumnos = (resAlumnos.status === 'fulfilled' ? resAlumnos.value?.data : dataExtra?.alumnos) || [];
      const listaSanciones = (resSanciones.status === 'fulfilled' ? resSanciones.value?.data : dataExtra?.sanciones) || [];

      const dataCompleta = {
        misCursos: cursosAsignados,
        todosLosCursos: listaTodosCursos,
        alumnos: listaAlumnos,
        historialSanciones: listaSanciones,
        historialInasistencias: dataExtra?.historialInasistencias || [],
        notasAlumnos: dataExtra?.notasAlumnos || [],
        mesasExamen: dataExtra?.mesasExamen || [],
        cronograma: dataExtra?.cronograma || []
      };

      setMisCursos(dataCompleta.misCursos);
      setTodosLosCursos(dataCompleta.todosLosCursos);
      setAlumnos(dataCompleta.alumnos);
      setHistorialSanciones(dataCompleta.historialSanciones);
      setHistorialInasistencias(dataCompleta.historialInasistencias);
      setNotasAlumnos(dataCompleta.notasAlumnos);
      setMesasExamen(dataCompleta.mesasExamen);
      setCronograma(dataCompleta.cronograma);

      if (cursosAsignados.length > 0) {
        setCursoAsistencia(prev => (prev && cursosAsignados.includes(prev) ? prev : cursosAsignados[0]));
      }

      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(dataCompleta));
    } catch {
      const cache = leerStorage(STORAGE_CACHE_KEY, null);
      if (cache) {
        const cursosCache = cache.misCursos || [];
        setMisCursos(cursosCache);
        setTodosLosCursos(cache.todosLosCursos || []);
        setAlumnos(cache.alumnos || []);
        setHistorialSanciones(cache.historialSanciones || []);
        setHistorialInasistencias(cache.historialInasistencias || []);
        setNotasAlumnos(cache.notasAlumnos || []);
        setMesasExamen(cache.mesasExamen || []);
        setCronograma(cache.cronograma || []);
        if (cursosCache.length > 0) {
          setCursoAsistencia(prev => prev || cursosCache[0]);
        }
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
        if (item.tipo === 'asistencia') {
          await api.post('/preceptor/asistencia', item.payload);
        } else if (item.tipo === 'sancion') {
          await api.post('/preceptor/sanciones', item.payload);
        } else if (item.tipo === 'justificacion') {
          await api.patch('/preceptor/justificaciones', item.payload);
        } else {
          await api.post(`/preceptor/sync/${item.tipo}`, item.payload);
        }
      } catch {
        errores.push(item);
      }
    }

    if (errores.length === 0) {
      localStorage.removeItem(STORAGE_SYNC_KEY);
      setPendientesSync(0);
      mostrarNotificacion('¡Todos los datos offline se sincronizaron con Supabase!');
      cargarDatosPreceptor();
    } else {
      localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(errores));
      setPendientesSync(errores.length);
    }
  }, [cargarDatosPreceptor, mostrarNotificacion]);

  //efectos
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      mostrarNotificacion('Conexión reestablecida. Sincronizando partes diarios...');
      sincronizarPendientesConSupabase();
    };

    const handleOffline = () => {
      setIsOnline(false);
      mostrarNotificacion('Modo Offline: Las asistencias y sanciones se guardarán localmente.');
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
    cargarDatosPreceptor();
  }, [cargarDatosPreceptor]);

  // operaciones y eventos
  const toggleCurso = (curso) => {
    if (misCursos.includes(curso)) {
      setMisCursos(misCursos.filter(c => c !== curso));
    } else {
      setMisCursos([...misCursos, curso]);
    }
  };

  const alumnosDeMisCursos = alumnos.filter(a => misCursos.includes(a.curso));

  const alumnosFiltrados = alumnosDeMisCursos.filter(alumno => {
    const nombre = (alumno.nombre || '').toLowerCase();
    const coincideBusqueda =
      nombre.includes(searchTerm.toLowerCase()) ||
      (alumno.dni && alumno.dni.toString().includes(searchTerm));
    const coincideDivision = divisionFilter === 'Todos' || alumno.curso === divisionFilter;
    const coincideTurno = turnoFilter === 'Todos' || alumno.turno === turnoFilter;
    return coincideBusqueda && coincideDivision && coincideTurno;
  });

  const alumnosCriticos = alumnosDeMisCursos.filter(a => (parseFloat(a.inasistencias) || 0) >= 12);

  const handleEstadoAsistenciaChange = (alumnoId, nuevoEstado) => {
    setAlumnos(prev => {
      const actualizados = prev.map(a => {
        if (String(a.id) !== String(alumnoId)) return a;
        const estadoAnterior = a.estado || 'Presente';
        if (estadoAnterior === nuevoEstado) return a;

        const valorAnterior = calcularValorFalta(estadoAnterior, espacioAsistencia);
        const valorNuevo = calcularValorFalta(nuevoEstado, espacioAsistencia);
        const diferencia = parseFloat((valorNuevo - valorAnterior).toFixed(2));
        const inasistenciasActuales = parseFloat(a.inasistencias) || 0;
        const nuevasInasistencias = Math.max(0, parseFloat((inasistenciasActuales + diferencia).toFixed(2)));

        return {
          ...a,
          estado: nuevoEstado,
          inasistencias: nuevasInasistencias
        };
      });

      const cache = leerStorage(STORAGE_CACHE_KEY, null);
      if (cache) {
        localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({ ...cache, alumnos: actualizados }));
      }
      return actualizados;
    });
  };

  const handleGuardarAsistencia = async () => {
    if (!cursoAsistencia) {
      mostrarNotificacion('Seleccioná un curso para registrar la asistencia.');
      return;
    }

    const alumnosDelCurso = alumnosDeMisCursos.filter(a => a.curso === cursoAsistencia);
    if (alumnosDelCurso.length === 0) {
      mostrarNotificacion('No hay alumnos cargados en el curso seleccionado.');
      return;
    }

    const payload = {
      fecha: fechaAsistencia,
      curso: cursoAsistencia,
      espacio: espacioAsistencia,
      asistencias: alumnosDelCurso.map(a => ({
        alumno_id: a.id,
        estado: a.estado || 'Presente',
        valor: calcularValorFalta(a.estado || 'Presente', espacioAsistencia)
      }))
    };

    if (!isOnline) {
      guardarEnColaOffline('asistencia', payload);
      mostrarNotificacion('Asistencia guardada localmente (Offline - Pendiente de Sync).');
      return;
    }

    try {
      setGuardando(true);
      await api.post('/preceptor/asistencia', payload);
      mostrarNotificacion('¡Asistencia registrada con éxito!');
    } catch {
      guardarEnColaOffline('asistencia', payload);
      mostrarNotificacion('Sin respuesta del servidor. Asistencia guardada localmente.');
    } finally {
      setGuardando(false);
    }
  };

  const handleDescargarParteDiario = () => {
    if (!cursoAsistencia) return;
    const alumnosDelCurso = alumnosDeMisCursos.filter(a => a.curso === cursoAsistencia);
    let contenido = `PARTE DIARIO DE ASISTENCIA - PRECEPTORÍA\n`;
    contenido += `Curso: ${cursoAsistencia} | Espacio: ${espacioAsistencia}\n`;
    contenido += `Fecha: ${fechaAsistencia}\n`;
    contenido += `-------------------------------------------\n\n`;

    if (alumnosDelCurso.length === 0) {
      contenido += `Sin estudiantes cargados en este curso.\n`;
    } else {
      alumnosDelCurso.forEach(a => {
        const estado = a.estado || 'Presente';
        contenido += `- ${a.nombre} (DNI: ${a.dni || '-'}): [${estado.toUpperCase()}]\n`;
      });
    }

    const blob = new Blob([contenido], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Parte_${cursoAsistencia.replace(/\s+/g, '_')}_${espacioAsistencia}_${fechaAsistencia}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDescargarReporteCriticos = () => {
    let contenido = `REPORTE DE ALUMNOS CON INASISTENCIAS CRÍTICAS\n`;
    contenido += `Fecha: ${fechaAsistencia}\n`;
    contenido += `-------------------------------------------\n\n`;

    if (alumnosCriticos.length === 0) {
      contenido += `No hay estudiantes en situación crítica (12 o más faltas).\n`;
    } else {
      alumnosCriticos.forEach(a => {
        const faltas = parseFloat(a.inasistencias) || 0;
        contenido += `- ${a.nombre} (${a.curso}) | DNI: ${a.dni || '-'} | Faltas: ${faltas} [${faltas > 15 ? 'LIBRE' : 'ALERTA'}]\n`;
      });
    }

    const blob = new Blob([contenido], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Reporte_Criticos_${fechaAsistencia}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleGuardarSancion = async () => {
    if (!sancionAlumnoId || !sancionMotivo.trim()) {
      mostrarNotificacion('Por favor seleccioná un alumno e ingresá el motivo.');
      return;
    }

    const alumnoEncontrado = alumnosDeMisCursos.find(a => String(a.id) === String(sancionAlumnoId));
    const payload = {
      alumno_id: sancionAlumnoId,
      alumno_nombre: alumnoEncontrado?.nombre || sancionAlumnoId,
      tipo: sancionTipo,
      motivo: sancionMotivo.trim(),
      fecha: sancionFecha
    };

    if (!isOnline) {
      const sancionLocal = { ...payload, id: generarIdTemporal() };
      setHistorialSanciones(prev => [sancionLocal, ...prev]);
      guardarEnColaOffline('sancion', payload);
      setSancionAlumnoId('');
      setSancionMotivo('');
      mostrarNotificacion('Sanción guardada localmente (Offline).');
      return;
    }

    try {
      setGuardando(true);
      const res = await api.post('/preceptor/sanciones', payload);
      const nuevaSancion = {
        ...payload,
        ...(res.data || {}),
        alumno_nombre: res.data?.alumno_nombre || payload.alumno_nombre
      };
      setHistorialSanciones(prev => [nuevaSancion, ...prev]);
      setSancionAlumnoId('');
      setSancionMotivo('');
      mostrarNotificacion('¡Sanción registrada correctamente!');
    } catch {
      const sancionLocal = { ...payload, id: generarIdTemporal() };
      setHistorialSanciones(prev => [sancionLocal, ...prev]);
      guardarEnColaOffline('sancion', payload);
      setSancionAlumnoId('');
      setSancionMotivo('');
      mostrarNotificacion('Sin respuesta del servidor. Sanción guardada localmente.');
    } finally {
      setGuardando(false);
    }
  };

  const handleJustificarFalta = async (e) => {
    e.preventDefault();
    if (!modalJustificar.registro) return;
    if (!modalJustificar.observacion.trim()) {
      mostrarNotificacion('Ingresá una observación para justificar la falta.');
      return;
    }

    const registro = modalJustificar.registro;
    const payload = {
      inasistenciaId: registro.id,
      observacion: modalJustificar.observacion.trim(),
      certificadoNombre: modalJustificar.certificadoNombre || null
    };

    setHistorialInasistencias(prev => prev.map(item =>
      item.id === registro.id
        ? { ...item, justificada: true, observacion: payload.observacion }
        : item
    ));

    if (!registro.justificada) {
      const descuento = parseFloat(registro.valor) || (registro.espacio === 'Taller' ? 0.5 : 1);
      setAlumnos(prev => prev.map(a => {
        if (String(a.id) === String(registro.alumnoId) || (registro.dni && String(a.dni) === String(registro.dni))) {
          const actual = parseFloat(a.inasistencias) || 0;
          return { ...a, inasistencias: Math.max(0, parseFloat((actual - descuento).toFixed(2))) };
        }
        return a;
      }));
    }

    setModalJustificar({ abierto: false, registro: null, observacion: '', certificadoNombre: '' });

    if (!isOnline) {
      guardarEnColaOffline('justificacion', payload);
      mostrarNotificacion('Justificación guardada localmente (Offline).');
      return;
    }

    try {
      await api.patch('/preceptor/justificaciones', payload);
      mostrarNotificacion('¡Inasistencia justificada correctamente!');
    } catch {
      guardarEnColaOffline('justificacion', payload);
      mostrarNotificacion('Guardado localmente hasta recuperar conexión.');
    }
  };

  const inasistenciasFiltradas = historialInasistencias.filter(i => {
    const nombre = (i.alumnoNombre || '').toLowerCase();
    return nombre.includes(searchTerm.toLowerCase()) ||
      String(i.dni || '').includes(searchTerm);
  });

  const notasFiltradas = notasAlumnos.filter(n => {
    const coincideCurso = divisionFilter === 'Todos' || n.curso === divisionFilter;
    const coincideBusqueda = (n.alumnoNombre || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (n.materia || '').toLowerCase().includes(searchTerm.toLowerCase());
    return coincideCurso && coincideBusqueda;
  });

  const cronogramaDelDia = cronograma.filter(c => c.dia === diaSeleccionado);

  if (cargando) {
    return (
      <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center text-white gap-3">
        <Loader2 className="animate-spin text-indigo-500" size={32} />
        <p className="text-sm font-medium">Cargando panel de preceptoría...</p>
      </div>
    );
  }

  // Modal / Pantalla de selección de cursos
  if (configurandoCursos) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 notranslate" translate="no">
        <div className="bg-white rounded-2xl p-6 max-w-2xl w-full shadow-xl space-y-6">
          <div>
            <h2 className="text-xl font-bold text-slate-800">Seleccioná tus Cursos a Cargo</h2>
            <p className="text-sm text-slate-500 mt-1">
              Marcá las divisiones de las que sos responsable.
            </p>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 max-h-80 overflow-y-auto p-1">
            {todosLosCursos.length > 0 ? (
              todosLosCursos.map((curso) => {
                const seleccionado = misCursos.includes(curso);
                return (
                  <button
                    key={curso}
                    type="button"
                    onClick={() => toggleCurso(curso)}
                    className={`py-2 px-3 rounded-xl font-semibold text-xs border transition flex justify-between items-center cursor-pointer ${
                      seleccionado
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{curso}</span>
                    {seleccionado && <span>✓</span>}
                  </button>
                );
              })
            ) : (
              <p className="col-span-6 text-xs text-slate-400 text-center py-4">No hay cursos cargados en el sistema.</p>
            )}
          </div>

          <div className="border-t pt-4 flex justify-between items-center">
            <span className="text-xs text-slate-500">
              Cursos seleccionados: <strong>{misCursos.length}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                if (misCursos.length === 0) {
                  alert('Debes seleccionar al menos un curso a cargo.');
                  return;
                }
                if (!misCursos.includes(cursoAsistencia)) {
                  setCursoAsistencia(misCursos[0]);
                }
                setConfigurandoCursos(false);
              }}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm rounded-lg shadow transition cursor-pointer"
            >
              Confirmar y Continuar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-gray-100 flex flex-col notranslate" translate="no">
      {/* Header Superior */}
      <header className="bg-white border-b border-slate-200 px-6 py-3 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-4">
          <span className="text-slate-800 font-semibold text-sm">
            Rol: <strong className="text-indigo-600">Preceptor</strong>
          </span>
          <span className="text-xs bg-slate-100 text-slate-600 px-3 py-1 rounded-lg border font-medium">
            {datosUsuario?.nombre || 'Preceptoría'}
          </span>
          <button
            type="button"
            onClick={() => setConfigurandoCursos(true)}
            className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg border border-slate-300 font-medium transition flex items-center gap-1.5 cursor-pointer"
          >
            <Settings size={14} /> Mis Cursos ({misCursos.length})
          </button>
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
        {/* Sidebar */}
        <aside className="w-64 shrink-0 bg-slate-900 text-slate-300 p-4 flex flex-col justify-between h-full overflow-y-auto">
          <div className="space-y-6">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">General</p>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'dashboard' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <Users size={16} /> Inicio
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('perfil')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'perfil' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <User size={16} /> Mis Datos
                </button>
              </nav>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Gestión Preceptoría</p>
              <nav className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('alumnos')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'alumnos' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <Users size={16} /> Mis Cursos y Alumnos
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('asistencia')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'asistencia' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <CalendarCheck size={16} /> Toma de Asistencia
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('justificaciones')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'justificaciones' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <CheckCircle2 size={16} /> Justificaciones
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('notas')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'notas' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  📊 Notas Alumnos
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('mesasExamen')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'mesasExamen' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  🎓 Mesas de Examen
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('sanciones')}
                  className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition cursor-pointer ${
                    activeTab === 'sanciones' ? 'bg-indigo-600 text-white' : 'hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <AlertTriangle size={16} /> Sanciones
                </button>
              </nav>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSalir}
            className="w-full py-2 px-3 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-sm transition mt-6 flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut size={16} /> Cerrar Sesión
          </button>
        </aside>

        {/* Contenido Principal */}
        <main className="flex-1 h-full overflow-y-auto p-8 relative">
          {mensajeExito && (
            <div className="fixed top-5 right-5 bg-emerald-600 text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-bounce z-50">
              <CheckCircle2 size={18} />
              <span className="text-sm font-semibold">{mensajeExito}</span>
            </div>
          )}

          {/* Vista 1: Dashboard */}
          {activeTab === 'dashboard' && (
            <div className="space-y-6">
              <div className="border-b border-slate-200 pb-3">
                <h1 className="text-2xl font-bold text-slate-800">Panel del Preceptor</h1>
                <p className="text-slate-500 text-xs mt-0.5">
                  Cursos a cargo: {misCursos.length > 0 ? misCursos.join(', ') : 'Ninguno asignado'}
                </p>
              </div>

              <div className="bg-indigo-900 text-white p-6 rounded-2xl shadow-sm space-y-1">
                <span className="text-xs font-semibold text-indigo-300 uppercase tracking-wide">Escuela Técnica</span>
                <h2 className="text-xl font-bold">Escuela Técnica N° 12 "Ing. José B. González"</h2>
                <p className="text-xs text-indigo-200">Av. del Libertador 8250, Buenos Aires</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs text-slate-500 font-medium">Total Alumnos A Cargo</span>
                  <p className="text-2xl font-bold text-slate-800 mt-1">{alumnosDeMisCursos.length}</p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-emerald-500">
                  <span className="text-xs text-slate-500 font-medium">Presentes Hoy</span>
                  <p className="text-2xl font-bold text-emerald-600 mt-1">
                    {alumnosDeMisCursos.filter(a => (a.estado || 'Presente') === 'Presente').length}
                  </p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-red-500">
                  <span className="text-xs text-slate-500 font-medium">Ausentes Hoy</span>
                  <p className="text-2xl font-bold text-red-600 mt-1">
                    {alumnosDeMisCursos.filter(a => a.estado === 'Ausente').length}
                  </p>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm border-l-4 border-l-amber-500">
                  <span className="text-xs text-slate-500 font-medium">Tardanzas Hoy</span>
                  <p className="text-2xl font-bold text-amber-600 mt-1">
                    {alumnosDeMisCursos.filter(a => a.estado === 'Tardanza').length}
                  </p>
                </div>
              </div>

              {/* Seguimiento crítico de inasistencias */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-bold text-slate-800 text-base">⚠️ Seguimiento Crítico de Inasistencias</h3>
                    <p className="text-xs text-slate-500">Estudiantes cercanos o por encima del límite institucional de 15 faltas</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleDescargarReporteCriticos}
                      className="text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      📥 Descargar Reporte
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('justificaciones')}
                      className="text-xs font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Gestionar justificaciones →
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {alumnosCriticos.length > 0 ? (
                    alumnosCriticos.map(a => (
                      <div key={a.id} className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-1">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-slate-800 text-xs">{a.nombre}</span>
                          <span className="text-[10px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-full">
                            {a.inasistencias} faltas
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">Curso: {a.curso} • DNI: {a.dni}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400 col-span-3 text-center py-4">Sin alumnos en situación crítica de inasistencias.</p>
                  )}
                </div>
              </div>

              {/* Cronograma Operativo */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-slate-800 text-base">📅 Cronograma Operativo</h3>
                  <div className="flex gap-1">
                    {diasSemana.map(dia => (
                      <button
                        key={dia}
                        type="button"
                        onClick={() => setDiaSeleccionado(dia)}
                        className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition cursor-pointer ${
                          diaSeleccionado === dia ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                        }`}
                      >
                        {dia.substring(0, 3)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  {cronogramaDelDia.length > 0 ? (
                    cronogramaDelDia.map((c, idx) => (
                      <div key={c.id || idx} className="p-3 bg-slate-50 rounded-xl border border-slate-100 flex justify-between items-center text-xs">
                        <div>
                          <span className="font-bold text-slate-800">{c.division}</span>
                          <span className="text-slate-500 ml-2">• {c.actividad}</span>
                        </div>
                        <span className="font-bold text-indigo-600">{c.horario}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400 text-center py-4">Sin actividades programadas para el día {diaSeleccionado}.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Vista 2: Mis Cursos / Alumnos */}
          {activeTab === 'alumnos' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Mis Cursos y Alumnos</h1>
                <p className="text-slate-500 text-sm">Listado de alumnos de tus divisiones asignadas ({alumnosFiltrados.length} mostrados)</p>
              </div>

              <div className="flex flex-wrap gap-4 items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                <div className="relative w-full md:w-64">
                  <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
                  <input
                    type="text"
                    placeholder="Buscar por Nombre o DNI..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-sm w-full focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">Turno:</span>
                  {['Todos', 'Mañana', 'Tarde'].map(turno => (
                    <button
                      key={turno}
                      type="button"
                      onClick={() => setTurnoFilter(turno)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${turnoFilter === turno ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                    >
                      {turno}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDivisionFilter('Todos')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${divisionFilter === 'Todos' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                  >
                    Todos
                  </button>
                  {misCursos.map(div => (
                    <button
                      key={div}
                      type="button"
                      onClick={() => setDivisionFilter(div)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${divisionFilter === div ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                    >
                      {div}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500">
                    <tr>
                      <th className="p-4">Alumno</th>
                      <th className="p-4">DNI</th>
                      <th className="p-4">Curso</th>
                      <th className="p-4">Turno</th>
                      <th className="p-4">Estado Hoy</th>
                      <th className="p-4">Inasistencias</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {alumnosFiltrados.length > 0 ? (
                      alumnosFiltrados.map(a => {
                        const faltas = parseFloat(a.inasistencias) || 0;
                        return (
                          <tr key={a.id} className="hover:bg-slate-50">
                            <td className="p-4 font-medium text-slate-800">{a.nombre}</td>
                            <td className="p-4">{a.dni}</td>
                            <td className="p-4">{a.curso}</td>
                            <td className="p-4">
                              <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                                a.turno === 'Mañana' ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-purple-50 text-purple-700 border border-purple-200'
                              }`}>
                                {a.turno || 'Mañana'}
                              </span>
                            </td>
                            <td className="p-4">
                              <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                (a.estado || 'Presente') === 'Presente' ? 'bg-emerald-100 text-emerald-800' :
                                a.estado === 'Tardanza' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'
                              }`}>
                                {a.estado || 'Presente'}
                              </span>
                            </td>
                            <td className="p-4">
                              <span className={`font-bold ${faltas > 15 ? 'text-rose-600' : faltas >= 12 ? 'text-amber-600' : 'text-slate-700'}`}>
                                {faltas}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-slate-400 text-xs">
                          No se encontraron alumnos para los filtros seleccionados.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Vista 3: Asistencia */}
          {activeTab === 'asistencia' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Toma de Asistencia Diaria</h1>
                <p className="text-slate-500 text-sm">
                  {espacioAsistencia === 'Taller'
                    ? 'Espacio Taller Técnico-Profesional (cómputo de medias faltas: 0.5)'
                    : 'Espacio Teoría General (ausencia completa: 1, tardanza: 0.5)'}
                </p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Curso / División</label>
                    <select
                      value={cursoAsistencia}
                      onChange={(e) => setCursoAsistencia(e.target.value)}
                      className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {misCursos.length > 0 ? (
                        misCursos.map(c => (
                          <option key={c} value={c}>{c}</option>
                        ))
                      ) : (
                        <option value="">Sin cursos asignados</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Espacio</label>
                    <select
                      value={espacioAsistencia}
                      onChange={(e) => setEspacioAsistencia(e.target.value)}
                      className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Teoría">Teoría</option>
                      <option value="Taller">Taller</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Fecha</label>
                    <input
                      type="date"
                      value={fechaAsistencia}
                      onChange={(e) => setFechaAsistencia(e.target.value)}
                      className="px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDescargarParteDiario}
                    className="px-4 py-2 bg-slate-700 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg shadow-sm transition cursor-pointer"
                  >
                    📥 Descargar Parte
                  </button>
                  <button
                    type="button"
                    onClick={handleGuardarAsistencia}
                    disabled={guardando}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-semibold text-sm rounded-lg shadow-sm transition flex items-center gap-2 cursor-pointer"
                  >
                    {guardando ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
                    Guardar Asistencia
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500">
                    <tr>
                      <th className="p-4">Alumno</th>
                      <th className="p-4">Turno</th>
                      <th className="p-4 text-center">Presente</th>
                      <th className="p-4 text-center">Ausente</th>
                      <th className="p-4 text-center">Tardanza</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {alumnosDeMisCursos.filter(a => a.curso === cursoAsistencia).length > 0 ? (
                      alumnosDeMisCursos
                        .filter(a => a.curso === cursoAsistencia)
                        .map(a => (
                          <tr key={a.id} className="hover:bg-slate-50">
                            <td className="p-4 font-medium text-slate-800">{a.nombre}</td>
                            <td className="p-4">
                              <span className="text-xs px-2 py-0.5 rounded bg-slate-100 font-medium text-slate-600">
                                {a.turno || 'Mañana'}
                              </span>
                            </td>
                            <td className="p-4 text-center">
                              <input
                                type="radio"
                                name={`asistencia-${a.id}`}
                                checked={(a.estado || 'Presente') === 'Presente'}
                                onChange={() => handleEstadoAsistenciaChange(a.id, 'Presente')}
                                className="w-4 h-4 accent-emerald-600 cursor-pointer"
                              />
                            </td>
                            <td className="p-4 text-center">
                              <input
                                type="radio"
                                name={`asistencia-${a.id}`}
                                checked={a.estado === 'Ausente'}
                                onChange={() => handleEstadoAsistenciaChange(a.id, 'Ausente')}
                                className="w-4 h-4 accent-red-600 cursor-pointer"
                              />
                            </td>
                            <td className="p-4 text-center">
                              <input
                                type="radio"
                                name={`asistencia-${a.id}`}
                                checked={a.estado === 'Tardanza'}
                                onChange={() => handleEstadoAsistenciaChange(a.id, 'Tardanza')}
                                className="w-4 h-4 accent-amber-600 cursor-pointer"
                              />
                            </td>
                          </tr>
                        ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-400 text-xs">
                          No hay alumnos cargados para el curso seleccionado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Vista 4: Justificaciones */}
          {activeTab === 'justificaciones' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Justificación de Inasistencias</h1>
                <p className="text-slate-500 text-sm">Buscá por nombre o DNI para cargar certificados médicos y regularizar faltas.</p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex items-center gap-3">
                <Search className="text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Buscar alumno por nombre o DNI..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full max-w-sm px-3 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500">
                    <tr>
                      <th className="p-4">Alumno</th>
                      <th className="p-4">DNI</th>
                      <th className="p-4">Fecha</th>
                      <th className="p-4">Espacio</th>
                      <th className="p-4 text-center">Estado</th>
                      <th className="p-4 text-center">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {inasistenciasFiltradas.length > 0 ? (
                      inasistenciasFiltradas.map(reg => (
                        <tr key={reg.id} className="hover:bg-slate-50">
                          <td className="p-4 font-bold text-slate-800">{reg.alumnoNombre}</td>
                          <td className="p-4 text-xs">{reg.dni}</td>
                          <td className="p-4 text-xs">{reg.fecha}</td>
                          <td className="p-4 text-xs">{reg.espacio || 'Teoría'}</td>
                          <td className="p-4 text-center">
                            <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                              reg.justificada ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {reg.justificada ? 'Justificada' : 'Sin Justificar'}
                            </span>
                          </td>
                          <td className="p-4 text-center">
                            {!reg.justificada ? (
                              <button
                                type="button"
                                onClick={() => setModalJustificar({ abierto: true, registro: reg, observacion: '', certificadoNombre: '' })}
                                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                              >
                                Justificar
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">{reg.observacion || 'Certificado registrado'}</span>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-xs text-slate-400">
                          No hay registros de inasistencias para mostrar.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {modalJustificar.abierto && (
                <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                  <form onSubmit={handleJustificarFalta} className="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 p-6 space-y-4">
                    <div className="flex justify-between items-center border-b pb-3">
                      <div>
                        <h2 className="text-base font-bold text-slate-800">Justificar Inasistencia</h2>
                        <p className="text-xs text-slate-500">
                          {modalJustificar.registro?.alumnoNombre} - {modalJustificar.registro?.fecha}
                        </p>
                      </div>
                      <button type="button" onClick={() => setModalJustificar({ abierto: false, registro: null, observacion: '', certificadoNombre: '' })} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Motivo / Observación *</label>
                        <textarea
                          rows={3}
                          placeholder="Ej: Certificado médico presentado por tutor..."
                          value={modalJustificar.observacion}
                          onChange={(e) => setModalJustificar({ ...modalJustificar, observacion: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg text-xs bg-slate-50"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Adjuntar comprobante (Opcional)</label>
                        <input
                          type="file"
                          onChange={(e) => setModalJustificar({ ...modalJustificar, certificadoNombre: e.target.files[0]?.name || '' })}
                          className="w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 border-t pt-3">
                      <button
                        type="button"
                        onClick={() => setModalJustificar({ abierto: false, registro: null, observacion: '', certificadoNombre: '' })}
                        className="px-4 py-2 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl"
                      >
                        Cancelar
                      </button>
                      <button type="submit" className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl cursor-pointer">
                        Confirmar Justificación
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* Vista 5: Notas Alumnos */}
          {activeTab === 'notas' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Notas de Alumnos</h1>
                <p className="text-slate-500 text-sm">Consulta de calificaciones registradas por los docentes en tus divisiones.</p>
              </div>

              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-3">
                <Search className="text-slate-400" size={16} />
                <input
                  type="text"
                  placeholder="Buscar por alumno o materia..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full max-w-xs px-3 py-1.5 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <select
                  value={divisionFilter}
                  onChange={(e) => setDivisionFilter(e.target.value)}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 font-medium"
                >
                  <option value="Todos">Todos mis cursos</option>
                  {misCursos.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500">
                    <tr>
                      <th className="p-4">Alumno</th>
                      <th className="p-4">Materia</th>
                      <th className="p-4">Curso</th>
                      <th className="p-4 text-center">Promedio</th>
                      <th className="p-4 text-center">Condición</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {notasFiltradas.length > 0 ? (
                      notasFiltradas.map((n, idx) => {
                        const prom = parseFloat(n.promedio) || 0;
                        return (
                          <tr key={n.id || idx} className="hover:bg-slate-50">
                            <td className="p-4 font-bold text-slate-800">{n.alumnoNombre}</td>
                            <td className="p-4 text-xs">{n.materia}</td>
                            <td className="p-4 text-xs">{n.curso}</td>
                            <td className="p-4 text-center font-bold">{n.promedio ?? '-'}</td>
                            <td className="p-4 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                                prom >= 6 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                              }`}>
                                {prom >= 6 ? 'Aprobado' : 'Desaprobado'}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-xs text-slate-400">
                          Sin registros de calificaciones disponibles.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Vista 6: Mesas de Examen */}
          {activeTab === 'mesasExamen' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Mesas de Examen</h1>
                <p className="text-slate-500 text-sm">Visibilidad de llamados, aulas asignadas e inscriptos de tus divisiones.</p>
              </div>

              <div className="space-y-3">
                {mesasExamen.length > 0 ? (
                  mesasExamen.map(mesa => (
                    <div key={mesa.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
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
                        </div>
                        <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                          <span>📅 {mesa.fecha}</span>
                          <span>🕒 {mesa.hora}</span>
                          <span>📍 {mesa.aula}</span>
                          <span>👥 {(mesa.inscriptos || []).length} inscriptos</span>
                        </div>
                      </div>
                      <span className="text-xs font-bold px-3 py-1 bg-indigo-50 text-indigo-700 rounded-lg border border-indigo-200">
                        Docente: {mesa.estadoDocente || 'Confirmado'}
                      </span>
                    </div>
                  ))
                ) : (
                  <div className="bg-white p-8 rounded-2xl border text-center text-slate-400 text-xs">
                    No hay mesas de examen programadas.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Vista 7: Perfil */}
          {activeTab === 'perfil' && (
            <div className="space-y-6">
              <h1 className="text-2xl font-bold text-slate-800">Mis Datos</h1>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-3 text-xs">
                  <h2 className="text-base font-bold text-slate-800 border-b border-slate-100 pb-2">Datos Personales</h2>
                  <p><strong>Nombre:</strong> {datosUsuario?.nombre || 'Preceptor'}</p>
                  <p><strong>DNI:</strong> {datosUsuario?.dni || '28.456.789'}</p>
                  <p><strong>Email:</strong> {datosUsuario?.email || 'preceptoria@et12.edu.ar'}</p>
                  <p><strong>Cargo:</strong> Preceptor</p>
                  <p><strong>Cursos Asignados:</strong> {misCursos.join(', ') || 'Ninguno'}</p>
                  <p><strong>Total de Alumnos Administrados:</strong> {alumnosDeMisCursos.length}</p>

                  <button
                    type="button"
                    onClick={() => setConfigurandoCursos(true)}
                    className="mt-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs rounded-lg transition cursor-pointer"
                  >
                    Cambiar Mis Cursos a Cargo
                  </button>
                </div>

                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-3 text-xs">
                  <h2 className="text-base font-bold text-slate-800 border-b border-slate-100 pb-2">Datos de la Escuela</h2>
                  <p><strong>Institución:</strong> Escuela Técnica N° 12 "Ing. José B. González"</p>
                  <p><strong>Dirección:</strong> Av. del Libertador 8250, Buenos Aires</p>
                  <p><strong>Ciclo Lectivo:</strong> 2026</p>
                </div>
              </div>
            </div>
          )}

          {/* Vista 8: Sanciones */}
          {activeTab === 'sanciones' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">Registro de Sanciones</h1>
                <p className="text-slate-500 text-sm">Aplica sanciones a alumnos de tus divisiones a cargo</p>
              </div>

              <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
                <h2 className="text-base font-semibold text-slate-800 border-b border-slate-200 pb-2">Registrar Nueva Sanción</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Seleccionar Alumno</label>
                    <select
                      value={sancionAlumnoId}
                      onChange={(e) => setSancionAlumnoId(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="">Buscar estudiante...</option>
                      {alumnosDeMisCursos.map(a => (
                        <option key={a.id} value={a.id}>{a.nombre} ({a.curso} - Turno {a.turno || 'Mañana'})</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Tipo de Sanción</label>
                    <select
                      value={sancionTipo}
                      onChange={(e) => setSancionTipo(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="Apercibimiento">Apercibimiento</option>
                      <option value="Amonestación">Amonestación</option>
                      <option value="Suspensión">Suspensión</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">Fecha</label>
                    <input
                      type="date"
                      value={sancionFecha}
                      onChange={(e) => setSancionFecha(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">Motivo / Detalle</label>
                  <textarea
                    rows={3}
                    value={sancionMotivo}
                    onChange={(e) => setSancionMotivo(e.target.value)}
                    placeholder="Describí el motivo de la sanción..."
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleGuardarSancion}
                    disabled={guardando}
                    className="px-5 py-2 bg-red-600 hover:bg-red-700 disabled:bg-slate-400 text-white font-semibold text-sm rounded-lg shadow-sm transition flex items-center gap-2 cursor-pointer"
                  >
                    {guardando ? <Loader2 className="animate-spin" size={16} /> : <AlertTriangle size={16} />}
                    Aplicar Sanción
                  </button>
                </div>
              </div>

              {/* Historial de Sanciones */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-200 font-semibold text-slate-800 text-sm">
                  Historial Reciente de Sanciones
                </div>
                <table className="w-full text-left text-sm text-slate-600">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase font-semibold text-slate-500">
                    <tr>
                      <th className="p-4">Fecha</th>
                      <th className="p-4">Alumno</th>
                      <th className="p-4">Tipo</th>
                      <th className="p-4">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historialSanciones.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-4 text-center text-slate-400 text-xs">
                          No hay sanciones registradas aún.
                        </td>
                      </tr>
                    ) : (
                      historialSanciones.map((s, idx) => (
                        <tr key={s.id || idx} className="hover:bg-slate-50">
                          <td className="p-4 text-xs text-slate-500">{s.fecha}</td>
                          <td className="p-4 font-medium text-slate-800">{s.alumno_nombre || s.alumno_id}</td>
                          <td className="p-4">
                            <span className="px-2 py-0.5 rounded text-xs font-semibold bg-red-100 text-red-800">
                              {s.tipo}
                            </span>
                          </td>
                          <td className="p-4 text-slate-600">{s.motivo}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}