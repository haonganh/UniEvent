const { createServer } = require('node:http');
const { attachQuestionRealtime } = require('./lib/questionRealtime');
const requireAuth = require('./middleware/requireAuth');
const requireRole = require('./middleware/requireRole');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs')
const User = require('./models/User')
const express = require('express');
const swaggerUi = require('swagger-ui-express');
const openApi = require('./openapi.json');
const mongoose = require('mongoose');
const Event = require('./models/Event');
const eventRoutes = require('./routes/events');
const feedbackRoutes = require('./routes/feedback');
const { registrationRoutes, myRegistrationsRouter } = require('./routes/registrations');
const Registration = require('./models/Registration');
const { questionRoutes, voteRoutes } = require('./routes/questions');
const QuestionVote = require('./models/QuestionVote');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());

app.get('/api/openapi.json', (_req, res) => res.json(openApi));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(undefined, {
  customSiteTitle: 'UniEvent API Documentation',
  swaggerOptions: {
    url: '/api/openapi.json',
    validatorUrl: null,
    persistAuthorization: false,
  },
}));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'UniEvent API is running' });
});

app.use('/api/events', eventRoutes);
app.use('/api/events', registrationRoutes);
app.use('/api/events', questionRoutes);
app.use('/api/events', feedbackRoutes);
app.use('/api/questions', voteRoutes);
app.use('/api/me', myRegistrationsRouter);

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body ?? {}

  if (!name?.trim() || !email?.trim() || typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({
      message: 'Please provide your name, email, and a password of at least 8 characters.',
    })
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10)

    const user = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role: 'ATTENDEE',
    })

    return res.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Email is already in use.' })
    }

    console.error('Unable to create account:', error.message)
    return res.status(500).json({ message: 'Unable to create account.' })
  }
})
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body ?? {};

  if (
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    return res.status(400).json({
      message: 'Please enter your email and password.',
    });
  }

  try {
    const user = await User.findOne({
      email: email.trim().toLowerCase(),
    });

    if (!user) {
      return res.status(401).json({
        message: 'Email or password is incorrect.',
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: 'Email or password is incorrect.',
      });
    }

    const accessToken = jwt.sign(
      { role: user.role },
      process.env.JWT_SECRET,
      {
        subject: user.id,
        algorithm: 'HS256',
        expiresIn: '1h',
      }
    );

    return res.status(200).json({
      accessToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Unable to sign in:', error.message);

    return res.status(500).json({
      message: 'Unable to sign in. Please try again.',
    });
  }
});
app.get('/api/auth/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.auth.userId)
      .select('_id name email role')
      .lean();

    if (!user) {
      return res.status(401).json({
        message: 'Account no longer exists.',
      });
    }

    return res.status(200).json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Unable to load account:', error.message);

    return res.status(500).json({
      message: 'Unable to load your account. Please try again.',
    });
  }
});
app.get('/api/organizer/access', requireAuth, requireRole('ORGANIZER'), (req, res) => {
  res.json({ access: 'granted' });
});

app.get('/api/organizer/events', requireAuth, requireRole('ORGANIZER'), async (req, res) => {
  try {
    const events = await Event.find({ organizerId: req.auth.userId })
      .sort({ startAt: 1, _id: 1 })
      .lean();
    return res.json(events);
  } catch (error) {
    console.error('Unable to load organizer events:', error.name);
    return res.status(500).json({ message: 'Unable to load your events.' });
  }
});

async function start() {
  require('dotenv').config();
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured in server/.env');
  }
  if (!process.env.JWT_SECRET?.trim()) {
    throw new Error('JWT_SECRET is not configured in server/.env');
  }
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'unievent' });
  await Registration.init();
  await QuestionVote.init();
  const server = createServer(app);
  attachQuestionRealtime(server, app);
  server.listen(port, () => {
    console.log(`API running at http://localhost:${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Unable to start the API or connect to MongoDB:', error.message);
    process.exitCode = 1;
  });
}

module.exports = app;
