// Test runs only: answers message boxes with their first button, since nobody is there to click.
const { dialog } = require('electron');
globalThis.__boxes = [];
dialog.showMessageBox = async (...a) => { globalThis.__boxes.push(a.at(-1).message); return { response: 0 }; };
