const express = require('express');
const routingController = require('../controllers/routingController');
const { authenticateToken, authorizeRoles } = require('../middleware/auth');

const router = express.Router();
router.get(
  '/safe',
  authenticateToken,
  authorizeRoles('citizen', 'ngo', 'authority', 'admin'),
  routingController.getSafeRoutes,
);

module.exports = router;
