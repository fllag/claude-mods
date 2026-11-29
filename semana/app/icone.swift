// Desenha o ícone do Canteiro em PNG 1024 x 1024: o símbolo da Hospedin em
// branco sobre o roxo e, embaixo dele, o canteiro da semana, uma coluna de
// tarefas por dia, com a de hoje em amarelo.
// Uso: icone <simbolo-branco.png> <saida.png>
import AppKit

let lado: CGFloat = 1024
let roxo = NSColor(srgbRed: 0x76 / 255, green: 0x5A / 255, blue: 0xA6 / 255, alpha: 1)
let amarelo = NSColor(srgbRed: 0xFB / 255, green: 0xDE / 255, blue: 0x64 / 255, alpha: 1)

let argumentos = CommandLine.arguments
guard argumentos.count == 3, let simbolo = NSImage(contentsOfFile: argumentos[1]),
  let pixels = simbolo.representations.first, pixels.pixelsHigh > 0
else {
  FileHandle.standardError.write(Data("Uso: icone <simbolo-branco.png> <saida.png>\n".utf8))
  exit(1)
}

let imagem = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: Int(lado), pixelsHigh: Int(lado), bitsPerSample: 8,
  samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: imagem)
NSGraphicsContext.current?.imageInterpolation = .high

/// Um retângulo medido de cima para baixo, como no painel.
func caixa(_ x: CGFloat, _ y: CGFloat, _ l: CGFloat, _ a: CGFloat) -> NSRect {
  NSRect(x: x, y: lado - y - a, width: l, height: a)
}

// Fundo na grade de ícones do macOS: 824 px com cantos de 185.
roxo.setFill()
NSBezierPath(roundedRect: caixa(100, 100, 824, 824), xRadius: 185, yRadius: 185).fill()

// O símbolo, na proporção do arquivo oficial.
let alturaDoSimbolo: CGFloat = 372
let larguraDoSimbolo = alturaDoSimbolo * CGFloat(pixels.pixelsWide) / CGFloat(pixels.pixelsHigh)
simbolo.draw(
  in: caixa(lado / 2 - larguraDoSimbolo / 2, 196, larguraDoSimbolo, alturaDoSimbolo),
  from: .zero, operation: .sourceOver, fraction: 1)

// O canteiro: uma coluna por dia, de domingo a sábado, sobre a borda da terra.
let alturas: [CGFloat] = [56, 112, 168, 140, 100, 76, 44]
let largura: CGFloat = 44, vao: CGFloat = 22, base: CGFloat = 790
let total = CGFloat(alturas.count) * largura + CGFloat(alturas.count - 1) * vao
let inicio = lado / 2 - total / 2
for (i, altura) in alturas.enumerated() {
  (i == 3 ? amarelo : NSColor.white).setFill()
  NSBezierPath(roundedRect: caixa(inicio + CGFloat(i) * (largura + vao), base - altura, largura, altura), xRadius: 12, yRadius: 12).fill()
}
NSColor.white.setFill()
NSBezierPath(roundedRect: caixa(inicio - 24, base + 16, total + 48, 16), xRadius: 8, yRadius: 8).fill()

NSGraphicsContext.restoreGraphicsState()
let png = imagem.representation(using: .png, properties: [:])!
try! png.write(to: URL(fileURLWithPath: argumentos[2]))
