import CoreGraphics
import Foundation
import ImageIO

// Both exports start from the same unscaled artwork, never from a padded ICNS.
let input = URL(fileURLWithPath: CommandLine.arguments[1])
let output = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
      image.width == 1024, image.height == 1024 else {
    fatalError("Expected 1024×1024 artwork at \(input.path)")
}

func render(side: Int, legacy: Bool, path: String) {
    let alpha: CGImageAlphaInfo = legacy ? .premultipliedLast : .noneSkipLast
    let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
                            bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: alpha.rawValue)!
    context.interpolationQuality = .high
    let canvas = CGRect(x: 0, y: 0, width: side, height: side)
    var body = canvas
    if legacy {
        // Big Sur–Sequoia: 824 px body on a 1024 px canvas. Align each size to
        // whole pixels so downsampling doesn't leave a translucent fringe.
        let inset = (CGFloat(side) * 100 / 1024).rounded()
        body = canvas.insetBy(dx: inset, dy: inset)
        let radius = body.width * 0.225
        context.addPath(CGPath(roundedRect: body, cornerWidth: radius, cornerHeight: radius, transform: nil))
        context.clip()
    }
    // Fill the source's transparent corners. Only the legacy tile is clipped;
    // macOS 26+ masks the full-bleed layer itself.
    context.setFillColor(CGColor(red: 0.04, green: 0.065, blue: 0.10, alpha: 1))
    context.fill(body)
    context.draw(image, in: body)

    let file = output.appendingPathComponent(path)
    let png = CGImageDestinationCreateWithURL(file as CFURL, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(png, context.makeImage()!, nil)
    guard CGImageDestinationFinalize(png) else { fatalError("Cannot write \(file.path)") }
}

for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        // Keep the 32px PNG (16pt @2x) and the 64px Retina image. The extra
        // 32pt @1x slot makes iconutil add ic05, which triggers a grey plate
        // in the 32px system preview when no compiled catalog is available.
        if points == 32 && scale == 1 { continue }
        let suffix = scale == 2 ? "@2x" : ""
        render(side: points * scale, legacy: true,
               path: "iconfile.iconset/icon_\(points)x\(points)\(suffix).png")
    }
}
render(side: 1024, legacy: false, path: "Icon.icon/Assets/Artwork.png")
