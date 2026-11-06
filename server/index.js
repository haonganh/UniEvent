const express = require('express');

const app = express();
const port = 3000;

app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'UniEvent API is running' });
});

app.listen(port, () => {
  console.log(`API running at http://localhost:${port}`);
});