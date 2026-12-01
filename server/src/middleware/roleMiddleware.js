// Expande un rol (número o texto) a todas sus equivalencias válidas
const expandirRol = (valor) => {
  if (valor === undefined || valor === null) return [];
  const r = String(valor).trim().toLowerCase();

  if (['1', 'alumno', 'estudiante'].includes(r)) return ['1', 'alumno', 'estudiante'];
  if (['2', 'preceptor'].includes(r)) return ['2', 'preceptor'];
  if (['3', 'profesor', 'docente'].includes(r)) return ['3', 'profesor', 'docente'];
  if (['4', 'director', 'directora', 'directivo'].includes(r)) return ['4', 'director', 'directora', 'directivo'];

  return [r];
};

// Middleware para restringir el acceso según roles específicos
const permitirRoles = (...rolesPermitidos) => {
  return (req, res, next) => {
    if (!req.usuario || (req.usuario.rol_id === undefined && !req.usuario.rol)) {
      return res.status(401).json({
        exito: false,
        mensaje: 'Acceso denegado. Información de usuario o rol no disponible.'
      });
    }

    const rolesDelUsuario = new Set([
      ...expandirRol(req.usuario.rol_id),
      ...expandirRol(req.usuario.rol)
    ]);

    const rolesAutorizados = rolesPermitidos.flatMap(expandirRol);
    const tienePermiso = rolesAutorizados.some((rol) => rolesDelUsuario.has(rol));

    if (!tienePermiso) {
      return res.status(403).json({
        exito: false,
        mensaje: 'No tenés los permisos necesarios para realizar esta acción.'
      });
    }

    next();
  };
};

module.exports = {
  permitirRoles
};