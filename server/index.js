require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const Event = require('./models/Event');

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'UniEvent API is running' });
});

app.get('/api/events', async (req, res) => {
  try {
    const events = await Event.find({ status: 'PUBLISHED' })
      .sort({ startAt: 1 })
      .lean();
    res.json(events);
  } catch (error) {
    console.error('Could not load events:', error.message);
    res.status(500).json({ message: 'Không thể tải danh sách sự kiện.' });
  }
});

async function start() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI chưa được cấu hình trong server/.env');
  }

  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'unievent' });
  app.listen(port, () => {
    console.log(`API running at http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error('Không thể khởi động API hoặc kết nối MongoDB:', error.message);
  process.exitCode = 1;
});
