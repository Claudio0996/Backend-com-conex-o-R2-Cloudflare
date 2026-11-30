const { Router } = require("express");

const { authMiddleware } = require("../../../middlewares/authMiddleware");
const { requireRole } = require("../../../middlewares/roleMiddleware");
const userController = require("../controller/userController");

const router = Router();

router.get("/users", authMiddleware, requireRole("admin"), userController.listUsers);

router.patch("/users/:id/role", authMiddleware, requireRole("admin"), userController.updateUserRole);

module.exports = router;
