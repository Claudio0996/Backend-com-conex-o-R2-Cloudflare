const { Router } = require("express");

const uploadMiddleware = require("../../../middlewares/normalizeFileMiddleware");
const { authMiddleware } = require("../../../middlewares/authMiddleware");
const { requireRole } = require("../../../middlewares/roleMiddleware");
const slideController = require("../controller/slideController");

const router = Router();

router.get("/slides", authMiddleware, slideController.getSlides);

router.get("/active-slides", slideController.getActiveSlides);

router.patch("/slides/reorder", authMiddleware, requireRole("editor", "admin"), slideController.reorderSlides);

router.post("/slide", authMiddleware, requireRole("editor", "admin"), uploadMiddleware, slideController.createSlide);

router.put(
  "/slide/:id",
  authMiddleware,
  requireRole("editor", "admin"),
  uploadMiddleware,
  slideController.updateSlide,
);

router.delete("/slide/:id", authMiddleware, requireRole("admin"), slideController.deleteSlide);

module.exports = router;
