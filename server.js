// backend/server.js
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
require('dotenv').config();
const { startCronJobs } = require('./utils/cron');

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(
  cors({
    origin: '*',
  }),
); // Allow cross-origin requests
app.use(express.json()); // Parse JSON bodies

// Import Routes
app.use('/api/auth', require('./routes/authRoutes'));
// Other routes (users, complaints, admin) will be added here later
app.use('/api/complaints', require('./routes/complaints'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/warden', require('./routes/wardenAdminRoutes'));
app.use('/api/data', require('./routes/publicDataRoutes'));
app.use('/api/crud', require('./routes/crudRoutes'));
// Serve static files (uploads)
app.use('/uploads', express.static('uploads'));

// Basic Health Check Route
app.get('/', (req, res) => {
  res.send('Hostel Management API Running!');
});

// Start Server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Accessible on your network at: http://192.168.29.206:${PORT}`);
  startCronJobs();
});