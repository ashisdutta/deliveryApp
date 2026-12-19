import express from "express";
import dotenv from "dotenv";
import mainRouter from "./routes/app.js";
import cors from "cors";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;

app.set("trust proxy", 1);

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(",").map((o) => o.trim()).filter(Boolean)
  : null;

// Restrict CORS in production unless explicit origins are configured
app.use(
  cors({
    origin:
      allowedOrigins ??
      (process.env.NODE_ENV === "production" ? false : "*"),
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json());

// 2. Mount your core routes
app.use("/api", mainRouter);

// 3. Start listening on the local network space (skip auto-listen inside Jest tests)
if (!process.env.JEST_WORKER_ID) {
  app.listen(Number(PORT), "0.0.0.0", () => {
    console.log(`🚀 Server listening globally on network port ${PORT}`);
    console.log(`👉 Double check your Mac's current Wi-Fi IP and update your frontend .env accordingly!`);
  });
}

export { app };