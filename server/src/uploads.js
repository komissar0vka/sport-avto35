import multer from 'multer'
import path from 'node:path'
import fs from 'node:fs'
import { newId } from './crypto.js'

// Same directory/URL scheme as admin.js's push-campaign image upload (`/img/uploads/` ->
// /var/www/sport-avto35/uploads/ via nginx alias) — outside the git-tracked /root/sport-avto35
// tree, since nginx runs as www-data and can't traverse into /root at all (chmod 700).
export const UPLOADS_DIR = '/var/www/sport-avto35/uploads'
fs.mkdirSync(UPLOADS_DIR, { recursive: true })

// Chat attachments: images/video/PDF only, deliberately not arbitrary file types. These are
// served same-origin via the nginx alias above — an uploaded .html or SVG-with-embedded-script
// would be a real stored-XSS vector at that point, so the allowlist avoids that class of risk
// entirely rather than trying to sanitize uploaded content.
const chatUploadMulter = multer({
  storage: multer.diskStorage({
    destination: UPLOADS_DIR,
    filename: (req, file, cb) => cb(null, `${newId()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^(image\/(png|jpe?g|webp|gif)|video\/(mp4|webm|quicktime|x-m4v)|application\/pdf)$/.test(file.mimetype)),
})

export function attachmentTypeFor(mimetype) {
  if (mimetype.startsWith('image/')) return 'image'
  if (mimetype.startsWith('video/')) return 'video'
  return 'file'
}

// multer's own error (file too large, or fileFilter's silent reject leaving req.file unset) would
// otherwise reach Express's default error handler as an unhandled 500 — wrapped here so a bad
// upload comes back as a clean 400 instead.
export function chatUploadSingle(req, res, next) {
  chatUploadMulter.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: 'upload_failed', message: err.message })
    next()
  })
}
