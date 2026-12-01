const db = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Mapea cualquier variante de nombre de rol al nombre oficial de la tabla roles
const normalizarNombreRol = (rol) => {
  if (!rol) return 'Estudiante';
  const r = String(rol).trim().toLowerCase();
  if (['1', 'alumno', 'estudiante'].includes(r)) return 'Estudiante';
  if (['2', 'profesor', 'docente'].includes(r)) return 'Docente';
  if (['3', 'preceptor'].includes(r)) return 'Preceptor';
  if (['4', 'director', 'directora', 'directivo'].includes(r)) return 'Director';
  return 'Estudiante';
};

// Registrar usuario
const registrar = async (req, res) => {
  const { dni, nombre, apellido, email, password, rol, rol_id, telefono } = req.body;

  if (!dni || !nombre || !email || !password) {
    return res.status(400).json({ error: 'Por favor completá DNI, nombre, email y contraseña' });
  }

  try {
    const existe = await db.query(
      'SELECT id FROM public.usuarios WHERE email = $1 OR dni = $2 LIMIT 1',
      [email, dni]
    );

    if (existe.rows.length > 0) {
      return res.status(400).json({ error: 'El email o DNI ya está registrado' });
    }

    // Buscar el rol_id en la tabla roles directamente
    let rolIdFinal = rol_id;
    if (!rolIdFinal) {
      const nombreRol = normalizarNombreRol(rol);
      const resRol = await db.query('SELECT id FROM public.roles WHERE nombre = $1 LIMIT 1', [nombreRol]);
      if (resRol.rows.length === 0) {
        return res.status(400).json({ error: 'Rol no válido' });
      }
      rolIdFinal = resRol.rows[0].id;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const query = `
      INSERT INTO public.usuarios (dni, nombre, apellido, email, password_hash, rol_id, telefono)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, dni, nombre, apellido, email, rol_id;
    `;
    const resultado = await db.query(query, [
      dni,
      nombre,
      apellido || '',
      email,
      passwordHash,
      rolIdFinal,
      telefono || null
    ]);

    return res.status(201).json({
      mensaje: 'Usuario registrado con éxito',
      usuario: resultado.rows[0]
    });
  } catch (error) {
    console.error('Error en registrar:', error.message);
    return res.status(500).json({ error: 'Error al registrar el usuario', detalle: error.message });
  }
};

// Iniciar sesión
const login = async (req, res) => {
  const { email, usuario, password } = req.body;
  const identificador = (email || usuario || '').trim();

  if (!identificador || !password) {
    return res.status(400).json({ error: 'Por favor ingresá usuario/email y contraseña' });
  }

  try {
    const resultado = await db.query(
      `SELECT u.*, r.nombre AS rol_nombre
       FROM public.usuarios u
       INNER JOIN public.roles r ON u.rol_id = r.id
       WHERE u.email = $1 OR u.dni = $1
       LIMIT 1`,
      [identificador]
    );
    const usuarioEncontrado = resultado.rows[0];

    if (!usuarioEncontrado) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    if (usuarioEncontrado.estado !== 'Activo') {
      return res.status(403).json({ error: 'Tu usuario se encuentra inactivo' });
    }

    const hashGuardado = usuarioEncontrado.password_hash;
    if (!hashGuardado) {
      return res.status(500).json({ error: 'El usuario tiene un formato de contraseña inválido.' });
    }

    const passwordValida = await bcrypt.compare(password, hashGuardado);
    if (!passwordValida) {
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }

    const rolNombre = usuarioEncontrado.rol_nombre;

    const token = jwt.sign(
      { id: usuarioEncontrado.id, rol: rolNombre, rol_id: usuarioEncontrado.rol_id },
      process.env.JWT_SECRET || 'secreto_super_seguro',
      { expiresIn: '12h' }
    );

    return res.json({
      mensaje: 'Login exitoso',
      token,
      usuario: {
        id: usuarioEncontrado.id,
        dni: usuarioEncontrado.dni,
        nombre: usuarioEncontrado.nombre,
        apellido: usuarioEncontrado.apellido,
        email: usuarioEncontrado.email,
        rol: rolNombre,
        rol_id: usuarioEncontrado.rol_id
      }
    });
  } catch (error) {
    console.error('Error interno en login:', error.message);
    return res.status(500).json({ error: 'Error interno en login', detalle: error.message });
  }
};

// Obtener perfil
const getPerfil = async (req, res) => {
  try {
    const usuarioId = req.usuario.id;

    const resultado = await db.query(
      `SELECT u.id, u.dni, u.nombre, u.apellido, u.email, u.telefono, u.rol_id, r.nombre AS rol_nombre
       FROM public.usuarios u
       INNER JOIN public.roles r ON u.rol_id = r.id
       WHERE u.id = $1
       LIMIT 1`,
      [usuarioId]
    );
    const usuario = resultado.rows[0];

    if (!usuario) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    return res.status(200).json({
      id: usuario.id,
      dni: usuario.dni,
      nombre: usuario.nombre,
      apellido: usuario.apellido,
      email: usuario.email,
      telefono: usuario.telefono,
      rol: usuario.rol_nombre,
      rol_id: usuario.rol_id
    });
  } catch (error) {
    console.error('Error al obtener perfil:', error.message);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

module.exports = { registrar, login, getPerfil };