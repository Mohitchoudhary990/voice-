const mongoose = require("mongoose");

const QAFlagSchema = new mongoose.Schema({
    field: String,
    issue: String,
    severity: { type: String, enum: ["warning", "error"], default: "warning" }
}, { _id: false });

const RecordSchema = new mongoose.Schema({
    rawText: { type: String, required: true },
    projectId: { type: String, default: "" },
    material: { type: String, default: "" },
    quantity: { type: Number, default: 0 },
    condition: { type: String, default: "unknown" },
    location: { type: String, default: "" },
    date: { type: String, default: "" },
    // QA Fields
    confidenceScore: { type: Number, default: 0, min: 0, max: 1 },
    qaScore: { type: Number, default: 0, min: 0, max: 100 },
    qaStatus: {
        type: String,
        enum: ["passed", "warnings", "failed", "pending"],
        default: "pending"
    },
    qaFlags: [QAFlagSchema],
    // Follow-up questionnaire answers (dynamic — only fields answered get saved)
    rating:          { type: Number, min: 1, max: 5 },
    quantityReason:  { type: String, default: "" },
    labourCount:     { type: Number },
    supervisorName:  { type: String, default: "" },
    completionTime:  { type: String, default: "" },
    safetyConcern:   { type: String, default: "" },
    equipmentUsed:   { type: String, default: "" },
    remarks:         { type: String, default: "" },
    // Metadata
    formTemplate: { type: String, default: "general" },
    agentId: { type: String, default: "anonymous" },
    createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Record", RecordSchema);