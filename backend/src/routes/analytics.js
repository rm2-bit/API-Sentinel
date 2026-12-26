import { Router } from 'express';
import { getOverviewAnalytics } from '../services/analyticsService.js';

const router = Router();

router.get('/overview', async (req, res, next) => {
  try {
    const data = await getOverviewAnalytics(req.query.hours || 24);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
