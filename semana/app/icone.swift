// Desenha o ícone do app em PNG 1024 x 1024: uma folha de calendário branca
// sobre o roxo da Hospedin, com as colunas de tarefas por dia do painel e a
// de hoje em amarelo. Uso: icone <saida.png>
import AppKit

let lado: CGFloat = 1024
let roxo = NSColor(srgbRed: 0x76 / 255, green: 0x5A / 255, blue: 0xA6 / 255, alpha: 1)
let amarelo = NSColor(srgbRed: 0xFB / 255, green: 0xDE / 255, blue: 0x64 / 255, alpha: 1)
let suave = NSColor(srgbRed: 0xEA / 255, green: 0xEF / 255, blue: 0xF6 / 255, alpha: 1)

let imagem = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: Int(lado), pixelsHigh: Int(lado), bitsPerSample: 8,
  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: imagem)

/// Um retângulo medido de cima para baixo, como no painel.
func caixa(_ x: CGFloat, _ y: CGFloat, _ l: CGFloat, _ a: CGFloat) -> NSRect {
  NSRect(x: x, y: lado - y - a, width: l, height: a)
}

// Fundo na grade de ícones do macOS: 824 px com cantos de 185.
roxo.setFill()
NSBezierPath(roundedRect: caixa(100, 100, 824, 824), xRadius: 185, yRadius: 185).fill()

// A folha e as duas argolas.
NSColor.white.setFill()
NSBezierPath(roundedRect: caixa(252, 300, 520, 450), xRadius: 56, yRadius: 56).fill()
for x in [372, 616] as [CGFloat] {
  NSBezierPath(roundedRect: caixa(x, 250, 36, 100), xRadius: 18, yRadius: 18).fill()
}
suave.setFill()
NSBezierPath(rect: caixa(252, 392, 520, 6)).fill()

// Uma coluna por dia, de domingo a sábado; hoje em amarelo.
let alturas: [CGFloat] = [70, 170, 240, 200, 150, 110, 60]
let largura: CGFloat = 42, vao: CGFloat = 22, base: CGFloat = 690
let inicio = lado / 2 - (CGFloat(alturas.count) * largura + CGFloat(alturas.count - 1) * vao) / 2
for (i, altura) in alturas.enumerated() {
  (i == 3 ? amarelo : roxo).setFill()
  NSBezierPath(roundedRect: caixa(inicio + CGFloat(i) * (largura + vao), base - altura, largura, altura), xRadius: 12, yRadius: 12).fill()
}

NSGraphicsContext.restoreGraphicsState()
let png = imagem.representation(using: .png, properties: [:])!
try! png.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
