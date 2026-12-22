const fs = require("node:fs");
const path = require("node:path");

const source = path.join(__dirname, "../src/data/skb");
const destination = path.join(__dirname, "../dist/data/skb");
if (fs.existsSync(source)) fs.cpSync(source, destination, { recursive: true });
