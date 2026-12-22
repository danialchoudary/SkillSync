import express from 'express';
import { getDatabaseHealth } from '../controllers/healthController.js';

const router = express.Router();

router.get('/db', getDatabaseHealth);

export default router;
