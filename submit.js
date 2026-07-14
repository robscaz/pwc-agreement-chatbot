import { getAccessToken } from "./_lib/docusignAuth.js";

// Maps the chatbot's answer object onto the Maestro workflow's trigger_inputs.
// Keys on the right must match the field names configured on the workflow's
// "Trigger: From an API call" step exactly (case-sensitive).
function buildTriggerInputs(answers) {
  return {
    Client_Legal_Name: answers.clientLegalName || "",
    Client_Address: answers.clientAddress || "",
    Client_Contact_Name: answers.clientContactName || "",
    Client_Contact_Email: answers.clientContactEmail || "",
    Service_Line: answers.serviceLine || "",
    Scope_Of_Services_Description: answers.scopeDescription || "",
    Engagement_Start_Date: answers.engagementStartDate || "",
    Multi_Year_Engagement: answers.multiYearEngagement || "No",
    Fee_Structure: answers.feeStructure || "",
    Retainer_Amount: answers.retainerAmount || "",
    Client_Regulated_Entity: answers.regulatedEntity || "No",
    Cross_Border_Data_Transfer: answers.crossBorderTransfer || "No",
    Conflict_Of_Interest_Identified: answers.conflictOfInterest || "No",
    Third_Party_Reliance: answers.thirdPartyReliance || "No",
    Liability_Cap_Requested: answers.liabilityCapRequested || "No",
    Liability_Cap_Amount: answers.liabilityCapAmount || "",
    Governing_Law: answers.governingLaw || "",
    Firm_Signatory_Name: answers.firmSignatoryName || "",
    Source: "PwC Agreement Desk Chatbot"
  };
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const answers = body.answers || {};

    if (!answers.clientLegalName) {
      return json({ ok: false, error: "clientLegalName is required" }, 400);
    }

    const requiredEnv = ["DS_INTEGRATION_KEY", "DS_USER_ID", "DS_PRIVATE_KEY", "DS_AUTH_SERVER", "DS_API_SERVER", "DS_ACCOUNT_ID", "DS_WORKFLOW_ID"];
    const missing = requiredEnv.filter((k) => !env[k]);
    if (missing.length) {
      return json({ ok: false, error: `Missing Cloudflare env vars: ${missing.join(", ")}` }, 500);
    }

    const accessToken = await getAccessToken(env);

    const triggerUrl = `https://${env.DS_API_SERVER}/v1/accounts/${env.DS_ACCOUNT_ID}/workflows/${env.DS_WORKFLOW_ID}/actions/trigger`;
    const instanceName = `Agreement Desk - ${answers.clientLegalName} - ${new Date().toISOString().slice(0, 10)}`;

    const triggerResp = await fetch(triggerUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        instance_name: instanceName,
        trigger_inputs: buildTriggerInputs(answers)
      })
    });

    const triggerData = await triggerResp.json().catch(() => ({}));

    if (!triggerResp.ok) {
      return json({ ok: false, error: "Docusign workflow trigger failed", detail: triggerData }, 502);
    }

    return json({ ok: true, instanceName, docusign: triggerData });
  } catch (err) {
    return json({ ok: false, error: err.message || String(err) }, 500);
  }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}
