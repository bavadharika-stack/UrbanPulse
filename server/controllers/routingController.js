const { safeRouteQuerySchema } = require('../services/routingRules');
const { RoutingError, getSafeRoutes } = require('../services/routing');

exports.getSafeRoutes = async (req, res) => {
  const parsed = safeRouteQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: 'Provide valid start and end coordinates no more than 15 km apart.',
    });
  }

  try {
    const result = await getSafeRoutes({ ...parsed.data, userId: req.user.id });
    return res.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof RoutingError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Safe route request failed:', error);
    return res.status(502).json({
      success: false,
      message: 'Walking routes are temporarily unavailable. Please try again later.',
    });
  }
};
