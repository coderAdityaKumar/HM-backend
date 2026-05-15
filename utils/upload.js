
const multer = require('multer');
const path = require('path');

// Set Storage Engine
const storage = multer.diskStorage({
    destination: './uploads/',
    filename: (req, file, cb) => {
        // Create a unique file name
        cb(null, file.fieldname + '-' + Date.now() + path.extname(file.originalname));
    },
});

// Initialize Upload
const upload = multer({
    storage: storage,
    limits: { fileSize: 10000000 }, // Limit to 10MB
    fileFilter: (req, file, cb) => {
        checkFileType(file, cb);
    },
}).single('visualEvidence'); // 'visualEvidence' must match the field name in the frontend form

// Check File Type
function checkFileType(file, cb) {
    // Allowed ext
    const filetypes = /jpeg|jpg|png|gif|mp4|mov|webp/;
    // Check ext
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    // Check mime type
    const mimetype = filetypes.test(file.mimetype);

    if (mimetype && extname) {
        return cb(null, true);
    } else {
        cb('Error: Images and Videos Only!');
    }
}

module.exports = upload;