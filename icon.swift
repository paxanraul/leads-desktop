import AppKit

let output = CommandLine.arguments[1]
let dimensions = [16, 32, 128, 256, 512]
let space = CGColorSpace(name: CGColorSpace.sRGB)!
func shade(_ value: CGFloat, _ alpha: CGFloat = 1) -> CGColor {
    CGColor(srgbRed: value, green: value, blue: value, alpha: alpha)
}

func icon(_ dimension: Int) -> Data {
    let context = CGContext(data: nil, width: dimension, height: dimension, bitsPerComponent: 8,
        bytesPerRow: dimension * 4, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let scale = CGFloat(dimension) / 1024
    context.scaleBy(x: scale, y: scale)
    let square = CGPath(roundedRect: CGRect(x: 91, y: 91, width: 842, height: 842),
        cornerWidth: 186, cornerHeight: 186, transform: nil)
    context.setShadow(offset: CGSize(width: 0, height: -19), blur: 45, color: shade(0, 0.4))
    context.addPath(square)
    context.setFillColor(shade(0.13))
    context.fillPath()
    context.setShadow(offset: .zero, blur: 0, color: nil)
    context.saveGState()
    context.addPath(square)
    context.clip()
    let colors = [shade(0.22), shade(0.08)] as CFArray
    let gradient = CGGradient(colorsSpace: space, colors: colors, locations: [0, 1])!
    context.drawLinearGradient(gradient, start: CGPoint(x: 512, y: 940), end: CGPoint(x: 512, y: 90), options: [])
    context.restoreGState()
    context.addPath(square)
    context.setLineWidth(4)
    context.setStrokeColor(shade(0.31))
    context.strokePath()

    let bubble = CGMutablePath()
    bubble.move(to: CGPoint(x: 345, y: 371))
    bubble.addQuadCurve(to: CGPoint(x: 280, y: 436), control: CGPoint(x: 280, y: 371))
    bubble.addLine(to: CGPoint(x: 280, y: 627))
    bubble.addQuadCurve(to: CGPoint(x: 345, y: 692), control: CGPoint(x: 280, y: 692))
    bubble.addLine(to: CGPoint(x: 679, y: 692))
    bubble.addQuadCurve(to: CGPoint(x: 744, y: 627), control: CGPoint(x: 744, y: 692))
    bubble.addLine(to: CGPoint(x: 744, y: 436))
    bubble.addQuadCurve(to: CGPoint(x: 679, y: 371), control: CGPoint(x: 744, y: 371))
    bubble.addLine(to: CGPoint(x: 501, y: 371))
    bubble.addLine(to: CGPoint(x: 385, y: 280))
    bubble.addLine(to: CGPoint(x: 385, y: 371))
    bubble.closeSubpath()
    context.addPath(bubble)
    context.setStrokeColor(shade(0.93))
    context.setLineJoin(.round)
    context.setLineWidth(43)
    context.strokePath()
    context.setLineCap(.round)
    context.setLineWidth(34)
    for (y, x) in [(566, 629), (486, 555)] {
        context.move(to: CGPoint(x: 401, y: y))
        context.addLine(to: CGPoint(x: x, y: y))
    }
    context.strokePath()
    return NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
}

for size in dimensions {
    try icon(size).write(to: URL(fileURLWithPath: "\(output)/icon_\(size)x\(size).png"))
    try icon(size * 2).write(to: URL(fileURLWithPath: "\(output)/icon_\(size)x\(size)@2x.png"))
}
