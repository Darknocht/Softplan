const express = require("express");
const cors = require("cors");
const fs = require("fs");
const yaml = require("yaml");
const swaggerUi = require("swagger-ui-express");
require("./db");
const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const taskRoutes = require("./routes/tasks");

const apiDocsFile = fs.readFileSync("./src/swagger.yaml", "utf8");
const swaggerDocument = yaml.parse(apiDocsFile);

const app = express();

app.use(cors());
app.use(express.json());
app.use("/api-docs/", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Mount API route groups
app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/tasks", taskRoutes);
app.use("/invitations", require("./routes/invitations"));

module.exports = app;
