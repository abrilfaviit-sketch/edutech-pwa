const db = require ('../db');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Registrar usuario
exports.registrar = async (req, res) => {
  const { nombre, apellido, email, password, rol } = req.body;

  try {
    const { data: existe } = await supabase
      .from('usuarios')
      .select('id')
      .eq('email', email)
      .single();

    if (existe) {
      return res.status(400).json({ error: 'El email ya está registrado' });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const query = `
      INSERT INTO usuarios (nombre, apellido, email, password_hash, rol)
      VALUES ($1, $2, $3, $4, $5) RETURNING id, nombre, apellido, email, rol;
    `;
    const nuevoUsuario = await db.query(query, [nombre, apellido, email, passwordHash, rol]);

    if (error) throw error;

    return res.status(201).json({ mensaje: 'Usuario registrado con éxito', usuario: nuevoUsuario });
  } catch (error) {
    console.error('Error en registrar:', error.message);
    return res.status(500).json({ error: 'Error al registrar el usuario' });
  }
};

const login = async (req, res) => {
  const { email, usuario, password } = req.body;
  const identificador = email || usuario;

  if (!identificador || !password) {
    return res.status(400).json({ error: 'Por favor ingresá usuario/email y contraseña' });
  }

  try {
    const { data: usuarioEncontrado, error } = await supabase
      .from('usuarios')
      .select('*')
      .eq('email', identificador)
      .maybeSingle();

    if (error) throw error;
    if (!usuarioEncontrado) return res.status(404).json({ error: 'Usuario no encontrado' });

    // usar el hash para más seguridad
    const hashGuardado = usuarioEncontrado.password_hash;
    if (!hashGuardado) {
      return res.status(500).json({ error: 'El usuario tiene un formato de contraseña antiguo o corrupto.' });
    }

    const passwordValida = await bcrypt.compare(password, hashGuardado);
    if (!passwordValida) return res.status(401).json({ error: 'Contraseña incorrecta' });

    const token = jwt.sign(
      { id: usuarioEncontrado.id, rol: usuarioEncontrado.rol },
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
        rol: usuarioEncontrado.rol
      }
    });
  } catch (error) {
    console.error('Error interno en login:', error.message);
    return res.status(500).json({ error: 'Error interno en login', detalle: error.message });
  }
};

const getPerfil = async (req, res) => {
  try {
    const usuarioId = req.usuario.id; 

    const { data: usuario, error } = await supabase
      .from('usuarios')
      .select('id, nombre, apellido, email, rol_id, roles(nombre)')
      .eq('id', usuarioId)
      .single();

    if (error || !usuario) return res.status(404).json({ error: 'Usuario no encontrado.' });

    return res.status(200).json({
      id: usuario.id,
      nombre: usuario.nombre,
      apellido: usuario.apellido,
      email: usuario.email,
      rol: usuario.roles?.nombre || 'usuario'
    });
  } catch (error) {
    console.error('Error al obtener perfil:', error.message);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  }
};

module.exports = { registrar, login, getPerfil };