const express = require("express");
const fs = require("fs");
const path = require("path");
const cors = require("cors");
const bodyParser = require("body-parser");
const mongoose = require("mongoose");
const multer = require("multer");
const { PDFDocument } = require("pdf-lib");
const crypto = require("crypto");

require("dotenv").config();

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: "50mb" }));

// STORAGE FOR PDF UPLOAD
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "pdfs"),
  filename: (req, file, cb) => {
    const pdfId = Date.now().toString();
    cb(null, `${pdfId}.pdf`);
  },
});
const upload = multer({ storage });

// ---- MONGO CONNECTION ----
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.log("Mongo Error:", err));

const DocSchema = new mongoose.Schema({
  pdfId: String,
  originalHash: String,
  signedHash: String,
  fields: Array,
});

const Doc = mongoose.model("Doc", DocSchema);

// HASH FUNCTION
const sha256 = (buf) =>
  crypto.createHash("sha256").update(buf).digest("hex");


// ---- UPLOAD PDF ROUTE ----
app.post("/upload-pdf", upload.single("pdf"), async (req, res) => {
  try {
    const filename = req.file.filename;        // e.g. "17135008392.pdf"
    const pdfId = filename.replace(".pdf", ""); 
    res.json({ pdfId, message: "PDF uploaded successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ---- SIGN PDF ROUTE ----
app.post("/sign-pdf", async (req, res) => {
  try {
    const { pdfId, signatureBase64, fields } = req.body;

    const pdfPath = path.join(__dirname, "pdfs", `${pdfId}.pdf`);
    if (!fs.existsSync(pdfPath)) {
      return res.status(404).json({ error: "PDF not found: " + pdfId });
    }

    const originalBytes = fs.readFileSync(pdfPath);
    const pdfDoc = await PDFDocument.load(originalBytes);

    // Decode Signature Image
    const base64Data = signatureBase64.split(",")[1];
    const sigBytes = Buffer.from(base64Data, "base64");
    const sigImage = await pdfDoc.embedPng(sigBytes);

    const imgW = sigImage.width;
    const imgH = sigImage.height;

    fields.forEach((f) => {
      const page = pdfDoc.getPage(f.page);
      const { width: pdfW, height: pdfH } = page.getSize();

      const boxW = f.wPct * pdfW;
      const boxH = f.hPct * pdfH;

      const boxX = f.leftPct * pdfW;
      const boxY = pdfH - (f.topPct + f.hPct) * pdfH;

      const scale = Math.min(boxW / imgW, boxH / imgH);
      const w = imgW * scale;
      const h = imgH * scale;

      const x = boxX + (boxW - w) / 2;
      const y = boxY + (boxH - h) / 2;

      page.drawImage(sigImage, { x, y, width: w, height: h });
    });

    const finalPdf = await pdfDoc.save();
    const fileName = `signed-${Date.now()}.pdf`;
    fs.writeFileSync(path.join(__dirname, "signed", fileName), finalPdf);

    res.json({
      signedUrl: `http://localhost:4000/signed/${fileName}`,
    });
  } catch (err) {
    console.log("ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});

app.use("/signed", express.static(path.join(__dirname, "signed")));

app.listen(process.env.PORT || 4000, () =>
  console.log("Backend running on port 4000")
);
