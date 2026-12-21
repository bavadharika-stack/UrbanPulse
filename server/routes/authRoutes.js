const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');
const { loginRateLimit, registrationRateLimit } = require('../middleware/rateLimits');

router.post('/register', registrationRateLimit, authController.register);
router.post('/login', loginRateLimit, authController.login);
router.get(
  '/me',
  authenticateToken,
  authorizeRoles('citizen', 'ngo', 'authority', 'admin'),
  authController.me,
);

module.exports = router;
