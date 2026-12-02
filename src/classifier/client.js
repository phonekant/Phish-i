const DOCUMENT_PATH = 'src/classifier/offscreen.html';
let creatingDocument;

async function ensureDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes:['OFFSCREEN_DOCUMENT'],
    documentUrls:[chrome.runtime.getURL(DOCUMENT_PATH)],
  });
  if (contexts.length) return;
  if (!creatingDocument) {
    creatingDocument = chrome.offscreen.createDocument({
      url:DOCUMENT_PATH,
      reasons:['DOM_PARSER','WORKERS'],
      justification:'Prepare observed email HTML and run the local phishing classifier in a worker.',
    }).finally(() => { creatingDocument = null; });
  }
  await creatingDocument;
}

export async function runClassifier(email) {
  await ensureDocument();
  // Only observed message fields enter the model. Raw authentication headers do not establish trusted results.
  const input = {
    sender:email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address,
    subject:email.subject,
    body:email.text,
    metadata:{
      html:email.html,
      urls:email.links.map(link => link.href),
      attachment_names:email.attachments.map(attachment => attachment.filename),
      'Reply-To':email.replyTo?.address || '',
    },
  };
  const response = await chrome.runtime.sendMessage({type:'phishi:classifyLocal',target:'classifier-offscreen',email:input});
  if (!response?.ok) throw new Error(response?.error || 'The local classifier did not respond.');
  return response.data;
}
