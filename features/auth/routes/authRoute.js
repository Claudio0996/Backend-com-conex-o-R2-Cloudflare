const { Router } = require("express");
const authController = require("../controller/authController");
const { loginRateLimiter, registerRateLimiter } = require("../../../middlewares/rateLimitMiddleware");

const router = Router();

router.post("/auth/register", registerRateLimiter, authController.registerUser);
router.post("/auth/login", loginRateLimiter, authController.loginUser);
router.post("/auth/refresh", authController.refreshSession);

module.exports = router;
