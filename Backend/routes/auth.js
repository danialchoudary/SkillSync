import express from 'express';
import {
  loginUser,
  logoutUser,
  registerUser,
  getCurrentUser
} from '../controllers/authController.js';
import { authMiddleware } from '../middleware/authMiddleware.js';
import { loginLimiter, registrationLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();

router.get('/me', authMiddleware, getCurrentUser);

// Register
router.post('/register', registrationLimiter, registerUser);

// Login
router.post('/login', loginLimiter, loginUser);

// Logout
router.post('/logout', logoutUser);

export default router;
