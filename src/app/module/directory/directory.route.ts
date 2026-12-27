import { Router } from "express";
import { Role } from "../../../generated/prisma/enums.js";
import { auth } from "../../middleware/auth.js";
import { DirectoryController } from "./directory.controller.js";

const router = Router();

// Personal data of everyone: admin only, on every route.
router.use(auth(Role.ADMIN));

router.get("/summary", DirectoryController.getSummary);
router.get("/users", DirectoryController.listUsers);
router.get("/users/:id", DirectoryController.getUserDetail);
router.get("/export", DirectoryController.exportUsers);

export const DirectoryRoutes = router;
