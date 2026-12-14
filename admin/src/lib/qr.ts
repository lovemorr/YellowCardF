const DEFAULT_VERIFY_URL = "https://yc.comesa.cc/YellowCard-policy-verify.html"

/**
 * Render a Yellow Card verification QR code directly to a PNG Blob on a single canvas.
 */
export async function renderQrPngBlob(
  yellowCardNumber: string,
  {
    transparent = false,
    verifyUrl = DEFAULT_VERIFY_URL,
    size = 1000,
    canvas,
  }: {
    transparent?: boolean
    verifyUrl?: string
    size?: number
    canvas?: HTMLCanvasElement
  } = {}
): Promise<Blob> {
  const QRCode = (await import("qrcode")).default
  const targetCanvas = canvas ?? document.createElement("canvas")
  const fullUrl = `${verifyUrl}?yellow_card_number=${yellowCardNumber}`

  await QRCode.toCanvas(targetCanvas, fullUrl, {
    width: size,
    margin: 2,
    color: {
      dark: "#000000",
      light: transparent ? "#00000000" : "#ffffff",
    },
  })

  return new Promise<Blob>((resolve, reject) => {
    targetCanvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error("Failed to encode QR PNG"))
    }, "image/png")
  })
}

/**
 * Generate and download a QR code PNG for a Yellow Card number.
 */
export async function downloadQrPng(
  yellowCardNumber: string,
  {
    transparent = false,
    verifyUrl = DEFAULT_VERIFY_URL,
    suffix = transparent ? "-transparent" : "",
  }: {
    transparent?: boolean
    verifyUrl?: string
    suffix?: string
  } = {}
): Promise<void> {
  const blob = await renderQrPngBlob(yellowCardNumber, { transparent, verifyUrl })
  const objectUrl = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.download = `${yellowCardNumber}${suffix}.png`
    link.href = objectUrl
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }
}
