const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const userRepository = require('./db');
const reportsRepository = require('./db/reports');
const locationsRepository = require('./db/locations');
const authRoutes = require('./routes/authRoutes');
const reportRoutes = require('./routes/reportRoutes');
const ngoRoutes = require('./routes/ngoRoutes');
const locationRoutes = require('./routes/locationRoutes');
const ratingRoutes = require('./routes/ratingRoutes');
const scoreRoutes = require('./routes/scoreRoutes');
const geocodeRoutes = require('./routes/geocodeRoutes');
const adminRoutes = require('./routes/adminRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const routingRoutes = require('./routes/routingRoutes');
const { uploadDirectory } = require('./middleware/reportUpload');
const { apiRateLimit } = require('./middleware/rateLimits');

const app = express();
const frontendDirectory = path.resolve(__dirname, '..', 'dist');
const frontendEntry = path.join(frontendDirectory, 'index.html');

// Middleware
app.set('trust proxy', 1);
app.use(helmet({
  // OpenStreetMap tile servers refuse requests that carry no Referer.
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", ...(config.isProduction ? [] : ["'unsafe-eval'"])],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: [
        "'self'",
        'data:',
        'blob:',
        'https://tile.openstreetmap.org',
        'https://*.tile.openstreetmap.org',
      ],
      fontSrc: ["'self'", 'data:'],
      manifestSrc: ["'self'"],
      workerSrc: ["'self'"],
      connectSrc: ["'self'", ...(config.isProduction ? [] : ['ws:', 'wss:'])],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
}));
app.use(cors({ origin: config.frontendUrl }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(uploadDirectory, {
  dotfiles: 'deny',
  fallthrough: false,
  index: false,
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));

// API Routes
app.use('/api', apiRateLimit);
app.use('/api/auth', authRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/ngo', ngoRoutes);
app.use('/api/locations', locationRoutes);
app.use('/api/ratings', ratingRoutes);
app.use('/api/scores', scoreRoutes);
app.use('/api/geocode', geocodeRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/routes', routingRoutes);

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'UrbanPulse API',
    timestamp: new Date().toISOString(),
  });
});

if (config.isProduction) {
  app.get('/sw.js', (req, res, next) => {
    res.type('application/javascript');
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(frontendDirectory, 'sw.js'), (error) => {
      if (error) next(error);
    });
  });
  app.get('/manifest.webmanifest', (req, res, next) => {
    res.type('application/manifest+json');
    res.sendFile(path.join(frontendDirectory, 'manifest.webmanifest'), (error) => {
      if (error) next(error);
    });
  });
  app.use(express.static(frontendDirectory, { index: false }));
  app.get('*', (req, res, next) => {
    const requestPath = req.path.toLowerCase();
    if (requestPath === '/api' || requestPath.startsWith('/api/')
      || requestPath === '/uploads' || requestPath.startsWith('/uploads/')) {
      return next();
    }
    return res.sendFile(frontendEntry, (error) => {
      if (error) next(error);
    });
  });
}

app.use((req, res) => {
  if (req.path.toLowerCase() === '/api' || req.path.toLowerCase().startsWith('/api/')) {
    return res.status(404).json({ success: false, message: 'API endpoint not found.' });
  }
  return res.status(404).json({ success: false, message: 'Resource not found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, message: 'Image must be 5 MB or smaller.' });
  }
  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ success: false, message: 'Upload exactly one image in the expected image field.' });
  }
  if (error.code === 'UPLOAD_INVALID_TYPE') {
    return res.status(400).json({ success: false, message: error.message });
  }
  if (error.status === 404 || error.code === 'ENOENT') {
    return res.status(404).json({ success: false, message: 'Image not found.' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Request body must contain valid JSON.' });
  }
  console.error('Unhandled API Error:', error);
  return res.status(500).json({ success: false, message: 'An unexpected server error occurred.' });
});

const startServer = async () => {
  if (config.isProduction && !fs.existsSync(frontendEntry)) {
    throw new Error('Production frontend build not found. Run npm run build before starting the server.');
  }
  fs.mkdirSync(uploadDirectory, { recursive: true });

  const seedAccounts = config.isProduction
    ? config.seedDemoData
    : config.seedDemoAccounts || config.seedDemoData;
  if (seedAccounts) {
    const missingPasswords = ['citizen', 'ngo', 'authority']
      .filter((role) => !config.demoPasswords[role]);
    if (missingPasswords.length) {
      throw new Error(`Demo seeding requires passwords for: ${missingPasswords.join(', ')}.`);
    }
    await userRepository.seedDemoAccounts();
  }
  if (config.seedDemoData) {
    const demoCitizen = await userRepository.findUserByEmail('demo@urbanpulse.com');
    await reportsRepository.seedDemoReports(demoCitizen.id);
    await locationsRepository.seedChennaiPlaces();
    await locationsRepository.seedDemoRatings(demoCitizen.id);
    await locationsRepository.seedDemoScoreHistory();
  }
  app.listen(config.port, '0.0.0.0', () => {
    console.log(`[UrbanPulse Server] Running on 0.0.0.0:${config.port}`);
  });
};

startServer().catch((error) => {
  console.error('Failed to start UrbanPulse API:', error);
  process.exitCode = 1;
});
