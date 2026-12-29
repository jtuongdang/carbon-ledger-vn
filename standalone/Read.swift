import Foundation
import PDFKit
import Vision
import ImageIO

enum Fault:Error {case invalid}
struct Page:Encodable {
    let rotation:Int
    let recognized:Bool
    var words:[Word]
}
struct Word:Encodable {
    var box:[Double]
    var text:String
    var score:Float
}

func readImage(_ image:CGImage) throws -> [Word] {
    let recognition=VNRecognizeTextRequest()
    recognition.recognitionLevel = .accurate
    recognition.usesLanguageCorrection=false
    let supported=try recognition.supportedRecognitionLanguages()
    recognition.recognitionLanguages=["vi-VN","en-US"].filter{supported.contains($0)}
    try VNImageRequestHandler(cgImage:image,options:[:]).perform([recognition])
    var words=[Word]()
    for observation in recognition.results ?? [] {
        guard let line=observation.topCandidates(1).first else {continue}
        let s=line.string
        for token in s.split(whereSeparator:{$0.isWhitespace}){
            let b=(try? line.boundingBox(for:token.startIndex..<token.endIndex))?.boundingBox ?? observation.boundingBox
            words.append(Word(box:[b.minX,1-b.maxY,b.maxX,1-b.minY],text:String(token),score:line.confidence))
        }
    }
    return words
}

func readPage(_ page:PDFPage) throws -> Page {
    let angle=page.rotation
    page.rotation=0
    let box=page.bounds(for:.cropBox)
    guard box.width>0 && box.height>0 && box.width<5000 && box.height<5000 && box.width*box.height<=3000000 else{throw Fault.invalid}
    var words=[Word]()
    if let s=page.string {
        guard s.utf16.count<150000 else{throw Fault.invalid}
        for token in s.split(whereSeparator:{$0.isWhitespace}){
            let range=NSRange(token.startIndex..<token.endIndex,in:s)
            guard let b=page.selection(for:range)?.bounds(for:page) else{continue}
            words.append(Word(box:[(b.minX-box.minX)/box.width,(box.maxY-b.maxY)/box.height,
                (b.maxX-box.minX)/box.width,(box.maxY-b.minY)/box.height],text:String(token),score:1))
        }
    }
    let scanned=words.isEmpty
    if scanned {
        guard let ctx=CGContext(data:nil,width:Int(ceil(box.width*2)),height:Int(ceil(box.height*2)),bitsPerComponent:8,bytesPerRow:0,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue) else{throw Fault.invalid}
        ctx.scaleBy(x:2,y:2)
        ctx.setFillColor(gray:1,alpha:1)
        ctx.fill(CGRect(origin:.zero,size:box.size))
        page.draw(with:.cropBox,to:ctx)
        guard let image=ctx.makeImage() else{throw Fault.invalid}
        words=try readImage(image)
    }
    return Page(rotation:angle,recognized:scanned,words:words)
}
func extract() throws -> [Page] {
    let data=FileHandle.standardInput.readDataToEndOfFile()
    if CommandLine.arguments.last=="pdf" {
        guard let pdf=PDFDocument(data:data),!pdf.isLocked,pdf.pageCount<=30 else{throw Fault.invalid}
        return try (0..<pdf.pageCount).map{index in
            guard let page=pdf.page(at:index) else{throw Fault.invalid}
            return try autoreleasepool{try readPage(page)}
        }
    }
    guard let src=CGImageSourceCreateWithData(data as CFData,nil),
    let image=CGImageSourceCreateThumbnailAtIndex(src,0,[
        kCGImageSourceCreateThumbnailFromImageAlways:true,
        kCGImageSourceCreateThumbnailWithTransform:true,
        kCGImageSourceThumbnailMaxPixelSize:4096] as CFDictionary) else{throw Fault.invalid}
    return [Page(rotation:0,recognized:true,words:try readImage(image))]
}
do { FileHandle.standardOutput.write(try JSONEncoder().encode(extract())) }
catch{exit(1)}
