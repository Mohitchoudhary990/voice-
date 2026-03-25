    // ─── QA Engine ────────────────────────────────────────────────────────────────`
    /**
     * Rule-based QA engine that validates parsed voice data.
     * Returns { qaScore, qaStatus, qaFlags[] }
     */
    function runQA(data, confidenceScore) {
        const flags = [];
        let deductions = 0;

        // 1. Confidence score check
        if (confidenceScore < 0.5) {
            flags.push({ field: "voice", issue: "Very low speech confidence (<50%) — please re-record", severity: "error" });
            deductions += 30;
        } else if (confidenceScore < 0.75) {
            flags.push({ field: "voice", issue: "Low speech confidence (<75%) — verify transcription", severity: "warning" });
            deductions += 10;
        }

        // 2. Required fields
        if (!data.projectId) {
            flags.push({ field: "projectId", issue: "Project ID is missing from speech", severity: "error" });
            deductions += 20;
        }

        if (!data.material) {
            flags.push({ field: "material", issue: "Material type not detected in speech", severity: "error" });
            deductions += 20;
        }

        // 3. Quantity validation
        if (!data.quantity || data.quantity <= 0) {
            flags.push({ field: "quantity", issue: "Quantity not found or is zero", severity: "error" });
            deductions += 20;
        } else if (data.quantity > 10000) {
            flags.push({ field: "quantity", issue: "Quantity unusually high (>10,000) — please verify", severity: "warning" });
            deductions += 10;
        }

        // 4. Condition validation
        const validConditions = ["good", "fair", "poor", "damaged", "new", "used", "worn"];
        if (!data.condition || data.condition === "unknown") {
            flags.push({ field: "condition", issue: "Condition not mentioned in speech", severity: "warning" });
            deductions += 10;
        } else if (!validConditions.includes(data.condition.toLowerCase())) {
            flags.push({ field: "condition", issue: `Unrecognised condition '${data.condition}'`, severity: "warning" });
            deductions += 5;
        }

        // 5. Location check
        if (!data.location) {
            flags.push({ field: "location", issue: "Location/site not mentioned", severity: "warning" });
            deductions += 10;
        }

        const qaScore = Math.max(0, 100 - deductions);
        let qaStatus = "passed";
        if (flags.some(f => f.severity === "error")) qaStatus = "failed";
        else if (flags.length > 0) qaStatus = "warnings";

        return { qaScore, qaStatus, qaFlags: flags };
    }

    // ─── Text Parser ───────────────────────────────────────────────────────────────
    function parseText(text) {
        const t = text.toLowerCase();

        // ── Project ID — ONLY explicit mentions like "project 101", "site ABC-5"
        // We never guess from random numbers to avoid filling the wrong value.
        const projectPatterns = [
            /\bproject\s+(?:id|number|no\.?|#)?\s*([a-z0-9][a-z0-9\-_]*)/i,
            /\bsite\s+(?:id|number|no\.?|#)?\s*([a-z0-9][a-z0-9\-_]*)/i,
            /\bjob\s+(?:id|number|no\.?)?\s*([a-z0-9][a-z0-9\-_]*)/i,
            /\bwork\s+order\s+([a-z0-9][a-z0-9\-_]*)/i,
        ];
        let projectId = "";
        for (const pat of projectPatterns) {
            const m = t.match(pat);
            if (m && m[1]) { projectId = m[1].toUpperCase(); break; 

            }
        }

        // ── Material
        const materials = ["cement", "steel", "sand", "gravel", "brick", "timber", "concrete", "pipe", "wire", "paint", "wood", "rebar", "plywood", "glass", "stone"];
        const material = materials.find(m => t.includes(m)) || "";

        // ── Quantity — must be paired with a unit
        const qtyMatch = t.match(/(\d+[\.,]?\d*)\s*(bags?|tons?|tonnes?|kg|kilograms?|pieces?|pcs?|units?|metres?|meters?|m\b|litres?|liters?|l\b|sheets?|rolls?|bundles?)/);
        const quantity = qtyMatch ? parseFloat(qtyMatch[1].replace(",", ".")) : 0;

        // ── Condition
        const conditionMap = {
            "good": "good", "fair": "fair", "poor": "poor",
            "damaged": "damaged", "broken": "damaged", "cracked": "damaged",
            "new": "new", "unused": "new", "used": "used",
            "worn": "worn", "excellent": "good", "bad": "poor", "okay": "fair", "ok": "fair"
        };
        const conditionKey = Object.keys(conditionMap).find(k => t.includes(k));
        const condition = conditionKey ? conditionMap[conditionKey] : "unknown";

        // ── Location — phrases like "at block A", "in sector 5", "near gate 2"
        const locationMatch = t.match(/\b(?:at|in|near|on|from|block|sector|zone|floor|ward|gate|area)\s+([a-z0-9][a-z0-9\s\-]*?)(?:\s*[,.]|$)/i);
        const location = locationMatch ? locationMatch[0].trim().replace(/[,.]$/, "") : "";

        // ── Date
        const today = new Date().toISOString().split("T")[0];
        const dateMatch = t.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/);
        const date = dateMatch ? dateMatch[1] : (t.includes("today") ? today : "");

        return { projectId, material, quantity, condition, location, date };
    }

    // ─── Routes ────────────────────────────────────────────────────────────────────
    const router = require("express").Router();
    const Record = require("../models/Record");

    // POST /api/records — Save a new voice record with QA
    // Manual field overrides from the frontend take priority over NLP-parsed values.
    router.post("/", async (req, res) => {
        try {
            const {
                rawText,
                confidenceScore = 0.8,
                formTemplate = "general",
                agentId = "anonymous",
                // Manual overrides — sent by the editable form fields
                projectId: manualProjectId,
                material: manualMaterial,
                quantity: manualQuantity,
                condition: manualCondition,
                location: manualLocation,
                date: manualDate,
                // ── Follow-up questionnaire answers (dynamic) ──────────────────
                rating,
                quantityReason,
                labourCount,
                supervisorName,
                completionTime,
                safetyConcern,
                equipmentUsed,
                remarks,
            } = req.body;

            if (!rawText) return res.status(400).json({ error: "rawText is required" });

            // Parse from speech first, then override with anything the user typed manually
            const nlp = parseText(rawText);
            const merged = {
                projectId: manualProjectId || nlp.projectId,
                material: manualMaterial || nlp.material,
                quantity: (manualQuantity !== undefined && manualQuantity !== "" && !isNaN(Number(manualQuantity)))
                    ? Number(manualQuantity) : nlp.quantity,
                condition: (manualCondition && manualCondition !== "") ? manualCondition : nlp.condition,
                location: manualLocation || nlp.location,
                date: manualDate || nlp.date,
            };

            const { qaScore, qaStatus, qaFlags } = runQA(merged, confidenceScore);

            const newRecord = new Record({
                rawText,
                ...merged,
                confidenceScore,
                qaScore,
                qaStatus,
                qaFlags,
                formTemplate,
                agentId,
                // Follow-up answers — only persist fields that were actually answered
                ...(rating !== undefined && { rating: Number(rating) }),
                ...(quantityReason && { quantityReason }),
                ...(labourCount !== undefined && !isNaN(Number(labourCount)) && { labourCount: Number(labourCount) }),
                ...(supervisorName && { supervisorName }),
                ...(completionTime && { completionTime }),
                ...(safetyConcern && { safetyConcern }),
                ...(equipmentUsed && { equipmentUsed }),
                ...(remarks && { remarks }),
            });
            
                await newRecord.save();
            res.status(201).json(newRecord);
        } catch (err) {
            console.error("Save error:", err);
            res.status(500).json({ error: err.message });
        }
    });

    // GET /api/records — Get all records
    router.get("/", async (req, res) => {
        try {
            const { status, limit = 50 } = req.query;
            const query = status ? { qaStatus: status } : {};
            const records = await Record.find(query).sort({ createdAt: -1 }).limit(Number(limit));
            res.json(records);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // DELETE /api/records/:id
    router.delete("/:id", async (req, res) => {
        try {
            await Record.findByIdAndDelete(req.params.id);
            res.json({ message: "Deleted" });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // POST /api/records/qa-check — Run QA only (no save)
    router.post("/qa-check", (req, res) => {
        try {
            const { rawText, confidenceScore = 0.8 } = req.body;
            if (!rawText) return res.status(400).json({ error: "rawText is required" });
            const parsed = parseText(rawText);
            const qa = runQA(parsed, confidenceScore);
            res.json({ parsed, ...qa });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // GET /api/records/stats — Session stats
    router.get("/stats", async (req, res) => {
        try {
            const total = await Record.countDocuments();
            const passed = await Record.countDocuments({ qaStatus: "passed" });
            const warnings = await Record.countDocuments({ qaStatus: "warnings" });
            const failed = await Record.countDocuments({ qaStatus: "failed" });
            const avgConfidence = await Record.aggregate([
                { $group: { _id: null, avg: { $avg: "$confidenceScore" } } }
            ]);
            res.json({
                total, passed, warnings, failed,
                avgConfidence: avgConfidence[0]?.avg?.toFixed(2) || 0
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    module.exports = router;