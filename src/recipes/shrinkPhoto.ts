/** Long enough for Claude to read small print, and a fraction of the size of a phone's photo. */
const MAX_SIDE = 2000
const QUALITY = 0.85

/**
 * A photo as an upright JPEG data URL, small enough to send and keep. Drawing it again also leaves
 * out what the phone stored with it, such as where it was taken. Rejects when it isn't a picture.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, MAX_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.naturalWidth * scale)
    canvas.height = Math.round(image.naturalHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    // A see-through picture would otherwise turn black as a JPEG.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', QUALITY)
  } finally {
    URL.revokeObjectURL(url)
  }
}
