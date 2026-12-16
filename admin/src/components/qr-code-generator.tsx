"use client"

import { useEffect, useRef, useState } from "react"
import QRCode from "qrcode"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { downloadQrPng, downloadQrSvg, getVerifyUrl, DEFAULT_VERIFY_URL } from "@/lib/qr"
import { QrCode, ImageIcon, Layers, FileCode2, Copy, Check, ExternalLink } from "lucide-react"

interface QRCodeGeneratorProps {
  yellowCardNumber: string
  verifyUrl?: string
}

export function QRCodeGenerator({ yellowCardNumber, verifyUrl }: QRCodeGeneratorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [downloading, setDownloading] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const baseUrl = verifyUrl || DEFAULT_VERIFY_URL
  const fullUrl = getVerifyUrl(yellowCardNumber, baseUrl)

  useEffect(() => {
    if (canvasRef.current && yellowCardNumber) {
      QRCode.toCanvas(canvasRef.current, fullUrl, {
        width: 180,
        margin: 2,
        errorCorrectionLevel: "M",
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      })
    }
  }, [yellowCardNumber, fullUrl])

  const handleDownloadPng = async (transparent: boolean) => {
    const type = transparent ? "transparent" : "white"
    setDownloading(type)
    try {
      await downloadQrPng(yellowCardNumber, { transparent, verifyUrl: baseUrl })
    } finally {
      setDownloading(null)
    }
  }

  const handleDownloadSvg = () => {
    setDownloading("svg")
    try {
      downloadQrSvg(yellowCardNumber, { transparent: true, verifyUrl: baseUrl })
    } finally {
      setDownloading(null)
    }
  }

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Fallback if clipboard unavailable
    }
  }

  if (!yellowCardNumber) return null

  return (
    <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-border dark:border-slate-800/50 bg-muted/30 dark:bg-slate-800/30 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <QrCode className="h-4 w-4 text-blue-500" />
          <span className="text-sm font-medium text-foreground">QR Code</span>
        </div>
        <a
          href={fullUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-blue-500 hover:text-blue-600 dark:text-blue-400"
          title="Open public verification page"
        >
          Verify <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <CardContent className="p-4 space-y-4">
        {/* QR Code Preview */}
        <div className="flex justify-center">
          <div className="p-3 bg-white rounded-xl shadow-sm">
            <canvas ref={canvasRef} className="block" />
          </div>
        </div>

        {/* Yellow Card Number Badge */}
        <div className="flex justify-center">
          <span className="px-3 py-1 text-xs font-mono font-medium bg-muted dark:bg-slate-800 text-muted-foreground rounded-full">
            {yellowCardNumber}
          </span>
        </div>

        {/* Instant Download Options */}
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground text-center">Instant Download</p>
          <div className="grid grid-cols-3 gap-2">
            <Button
              onClick={() => handleDownloadPng(false)}
              variant="outline"
              size="sm"
              disabled={downloading !== null}
              className="h-9 rounded-lg border-border dark:border-slate-700 hover:bg-muted dark:hover:bg-slate-800 transition-colors"
            >
              {downloading === "white" ? (
                <div className="h-3.5 w-3.5 mr-1 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <ImageIcon className="h-3.5 w-3.5 mr-1" />
              )}
              <span className="text-xs">White</span>
            </Button>
            <Button
              onClick={() => handleDownloadPng(true)}
              variant="outline"
              size="sm"
              disabled={downloading !== null}
              className="h-9 rounded-lg border-border dark:border-slate-700 hover:bg-muted dark:hover:bg-slate-800 transition-colors"
            >
              {downloading === "transparent" ? (
                <div className="h-3.5 w-3.5 mr-1 border-2 border-current border-t-transparent rounded-full animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5 mr-1" />
              )}
              <span className="text-xs">Clear</span>
            </Button>
            <Button
              onClick={handleDownloadSvg}
              variant="outline"
              size="sm"
              disabled={downloading !== null}
              className="h-9 rounded-lg border-border dark:border-slate-700 hover:bg-muted dark:hover:bg-slate-800 transition-colors"
            >
              <FileCode2 className="h-3.5 w-3.5 mr-1" />
              <span className="text-xs">SVG</span>
            </Button>
          </div>
          <Button
            onClick={handleCopyUrl}
            variant="ghost"
            size="sm"
            className="w-full h-8 text-xs text-muted-foreground hover:text-foreground rounded-lg"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
                Verification URL copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 mr-1.5" />
                Copy verification URL
              </>
            )}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
