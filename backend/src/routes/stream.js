import { Router } from 'express';
import { attachSseClient } from '../services/streamService.js';

const router = Router();

router.get('/', (req, res) => {
  attachSseClient(req, res);
});

export default router;
