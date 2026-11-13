require('dotenv').config();
const mongoose = require('mongoose');
const Event = require('../models/Event');

function futureDate(daysFromNow, hour) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

const samples = [
  {
    seedKey: 'workshop-react-co-ban',
    title: 'Workshop React cơ bản',
    description: 'Làm quen với component, props và state trong React.',
    startAt: futureDate(14, 14),
    endAt: futureDate(14, 17),
    mode: 'OFFLINE',
    location: 'Hội trường A',
    capacity: 100,
    reservedCount: 0,
    registrationDeadline: futureDate(13, 23),
    status: 'PUBLISHED',
  },
  {
    seedKey: 'workshop-git-github',
    title: 'Workshop Git và GitHub',
    description: 'Thực hành quản lý phiên bản và làm việc với repository.',
    startAt: futureDate(21, 9),
    endAt: futureDate(21, 11),
    mode: 'ONLINE',
    location: 'Link tham gia sẽ được gửi trước sự kiện',
    capacity: 80,
    reservedCount: 0,
    registrationDeadline: futureDate(20, 23),
    status: 'PUBLISHED',
  },
];

async function seed() {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured in server/.env');
  }

  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'unievent' });
  for (const event of samples) {
    await Event.updateOne(
      { seedKey: event.seedKey },
      { $setOnInsert: event },
      { upsert: true }
    );
  }
  console.log('Ensured that 2 sample events exist (rerunning does not create duplicates).');
}

seed()
  .catch((error) => {
    console.error('Unable to seed sample events:', error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
