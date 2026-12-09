import "dotenv/config";
import Groq from "groq-sdk";

async function listModels() {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("GROQ_API_KEY is missing");
  }

  const groq = new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });

  const response = await groq.models.list();

  console.log("\nModels available to your API key:\n");

  response.data.forEach((model) => {
    console.log(model.id);
  });
}

listModels().catch((error) => {
  console.error("Could not retrieve models:", {
    status: error.status,
    message: error.message,
    code: error.code,
  });

  process.exitCode = 1;
});