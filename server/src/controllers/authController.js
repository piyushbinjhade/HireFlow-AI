import asyncHandler from '../middleware/asyncHandler.js'
import { clearLoginAttempts } from '../middleware/loginRateLimit.js'
import { loginUser, registerUser } from '../services/authService.js'

export const register = asyncHandler(async (req, res) => {
  const result = await registerUser(req.body)
  res.status(201).json({
    success: true,
    message: 'Recruiter account created successfully',
    data: result,
  })
})

export const login = asyncHandler(async (req, res) => {
  const result = await loginUser(req.body)
  clearLoginAttempts(req)
  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: result,
  })
})

export const getCurrentUser = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Authenticated user retrieved successfully',
    data: { user: req.user },
  })
})
