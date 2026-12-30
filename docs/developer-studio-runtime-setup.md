# Solvexa Developer Studio — Runtime Setup

This guide explains the boundary between the browser tools and the external runtimes they can work with. Solvexa does not provision paid compute or store third-party credentials for these modules.

## Ollama local chat

1. Install and start Ollama on the computer that has the models.
2. Pull a model locally, for example: `ollama pull llama3.2:1b`.
3. Allow the Solvexa origin in Ollama's `OLLAMA_ORIGINS` setting. For the hosted dashboard, include `https://solvexa-74bx.onrender.com`; include your local development origin if applicable.
4. Restart Ollama, open Developer Studio → Ollama Connector, enter `http://localhost:11434`, and choose **Connect and load models**.
5. Select a model and send a prompt. The browser calls the configured Ollama server directly; prompts are not routed through the Solvexa backend.

The browser may enforce local-network access and CORS permissions. If the connection fails, check that Ollama is running, that the model is installed, and that the exact Solvexa origin is allowed. Do not expose Ollama's port publicly without appropriate network controls.

## n8n workflow import

1. Open Developer Studio → Workflow Builder.
2. Choose a Manual, Webhook, or Schedule trigger and an HTTP Request, Transform JSON, or Set Fields action.
3. For HTTP Request, use an HTTPS URL.
4. Download the n8n workflow JSON.
5. In your own n8n instance, import the JSON from a file, inspect the nodes, add any required credentials, and test before activating.

Solvexa creates an inactive workflow export. It does not connect to, activate, or execute workflows on an n8n instance. A webhook trigger will have its path assigned by n8n after import.

## Kubernetes manifests

Use the Kubernetes Tools panel to generate a Deployment and Service manifest. Review the image, namespace, replica count, port, resource limits and security context before applying it to a cluster you control. This module does not receive or store kubeconfig credentials and does not make live cluster changes.

## React Native starter

Use React Native Starter to generate an `App.js` file. Add it to an Expo or React Native project and run the project with the official development toolchain. The Solvexa hosted service does not build or sign native binaries.

## Learning progress

Learning progress is stored in the current browser's local storage. Use **Export progress backup** and **Import progress backup** to move it between browsers or devices. It is not yet synchronized to the signed-in account.
