// 画面の側で付帯情報を消せない形式（HEIC・TIFF など）の写真を、JPEG に作り直す。
// 画素だけを写すので、撮った場所や機種などの付帯情報は付かない。

import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum ImageConverter {
    static func jpeg(from url: URL, maxPixel: Int = 4096) throws -> Data {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { throw BridgeError("convert", "この写真は、読めなかった") }
        // 向きを画素に反映して、まっすぐな絵にする
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw BridgeError("convert", "この写真は、変換できなかった") }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(out, UTType.jpeg.identifier as CFString, 1, nil) else { throw BridgeError("convert", "この写真は、変換できなかった") }
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else { throw BridgeError("convert", "この写真は、変換できなかった") }
        return out as Data
    }
}
