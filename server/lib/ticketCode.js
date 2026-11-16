const { createHash, createHmac, randomBytes } = require('node:crypto');

function ticketCodeFor(nonce) {
  const key = process.env.TICKET_SECRET || process.env.JWT_SECRET;
  const hex = createHmac('sha256', key)
    .update('unievent:ticket:v1:' + nonce)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return hex.match(/.{4}/g).join('-');
}

function hashTicketCode(code) {
  return createHash('sha256').update(code.replace(/[-\s]/g, '').toUpperCase()).digest('hex');
}

function issueTicket() {
  const ticketNonce = randomBytes(24).toString('hex');
  return { ticketNonce, ticketCodeHash: hashTicketCode(ticketCodeFor(ticketNonce)) };
}

module.exports = { ticketCodeFor, hashTicketCode, issueTicket };
