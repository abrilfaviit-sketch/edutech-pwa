const db = require('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Registrar usuario
const registrar = async (req, res) => {
  const { nombre, apellido, email, password, rol } = req.body;

  if (!nombre || !email || !password) {
    return res.status(400).json({ error: 'Por favor completá nombre, email y contraseña' });
  }

  try {
    const existe = await db.query('SELECT id FROM usuarios WHERE email = $1 LIMIT 1', [email]);

    if (existe.rows.length > 0) {
      return res.status(400).json({ error: 'El email ya está registrado' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const query = `
      INSERT INTO usuarios (nombre, apellido, email, password_hash, rol)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, nombre, apellido, email, rol;
    `;
    const resultado = await db.query(query, [
      nombre,
      apellido || '',
      email,
      passwordHash,
      rol || 'alumno'
    ]);

    return res.status(201).json({
      mensaje: 'Usuario registrado con éxito',
      usuario: resultado.rows[0]
    });
  } catch (error) {
    console.error('Error en registrar:', error.message);
    return res.status(500).json({ error: 'Error al registrar el usuario' });
  }
};

// Iniciar sesión
const login = async (req, res) => {
  const { email, usuario, password } = req.body;
  const identificador = email || usuario;

  if (!identificador || !password) {
    return res.status(400).json({ error: 'Por favor ingresá usuario/email y contraseña' });
  }

  try {
    const resultado = await db.query('SELECT * FROM usuarios WHERE email = $1 LIMIT 1', [identificador]);
    const usuarioEncontrado = resultado.rows[0];

    if (!usuarioEncontrado) {
      return res.status(404).json({ error: 'Usuario no encontrado' });
    }

    const hashGuardado = usuarioEncontrado.password_hash;
    if (!hashGuardado) {
      return res.status(500).json({ error: 'El usuario tiene un formato de contraseña antiguo o corrupto.' });
    }

    const passwordValida = await bcrypt.compare(password, hashGuardado);
    if (!passwordValida) {
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }

    const rolUsuario = usuarioEncontrado.rol ?? usuarioEncontrado.rol_id ?? 'usuario';

    const token = jwt.sign(
      { id: usuarioEncontrado.id, rol: rolUsuario },
      process.env.JWT_SECRET || 'secreto_super_seguro',
      { expiresIn: '12h' }
    );

    return res.json({
      mensaje: 'Login exitoso',
      token,
      usuario: {
        id: usuarioEncontrado.id,
        nombre: usuarioEncontrado.nombre,
        apellido: usuarioEncontrado.apellido,
        email: usuarioEncontrado.email,
        rol: rolUsuario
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

    const resultado = await db.query('SELECT * FROM usuarios WHERE id = $1 LIMIT 1', [usuarioId]);
    const usuario = resultado.rows[0];

    if (!usuario) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }

    return res.status(200).json({
      id: usuario.id,
      nombre: usuario.nombre,
      apellido: usuario.apellido,
      email: usuario.email,
      rol: usuario.rol ?? usuario.rol_id ?? 'usuario'
    });
  } catch (error) {
    console.error('Error al obtener perfil:', error.message);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

module.exports = { registrar, login, getPerfil };