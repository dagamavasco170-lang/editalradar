"""Supervised fine-tuning using a small LoRA adapter."""
import argparse, json
from pathlib import Path
import torch
from datasets import load_dataset
from peft import LoraConfig
from transformers import AutoTokenizer
from trl import SFTConfig, SFTTrainer
from common import MODEL_ID
from prepare_dataset import validate_sft_training_data

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--model-id", default=MODEL_ID)
    parser.add_argument("--epochs", type=float, default=1.0)
    parser.add_argument("--max-length", type=int, default=2048)
    args = parser.parse_args()
    training_manifest = validate_sft_training_data(args.data_dir)
    train_file, validation_file = args.data_dir / "sft-train.jsonl", args.data_dir / "sft-validation.jsonl"
    data = load_dataset("json", data_files={"train": str(train_file), "validation": str(validation_file)})
    if len(data["train"]) < 2 or len(data["validation"]) < 1:
        raise SystemExit("SFT exige no mínimo 2 exemplos de treino e 1 de validação.")
    if not torch.cuda.is_available():
        raise SystemExit("GPU gratuita não detectada. O treinamento foi interrompido; não existe fallback pago ou em CPU.")
    tokenizer = AutoTokenizer.from_pretrained(args.model_id, trust_remote_code=False)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "right"
    lora = LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05, bias="none", task_type="CAUSAL_LM",
                      target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"])
    config = SFTConfig(
        output_dir=str(args.output_dir), num_train_epochs=args.epochs,
        per_device_train_batch_size=1, per_device_eval_batch_size=1,
        gradient_accumulation_steps=8, learning_rate=1e-4,
        logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
        load_best_model_at_end=True, metric_for_best_model="eval_loss",
        greater_is_better=False, max_length=args.max_length,
        assistant_only_loss=True, gradient_checkpointing=True,
        fp16=torch.cuda.is_available(), bf16=False, report_to="none",
        save_total_limit=2, seed=42,
    )
    trainer = SFTTrainer(model=args.model_id, args=config, train_dataset=data["train"],
                         eval_dataset=data["validation"], processing_class=tokenizer, peft_config=lora)
    trainer.train()
    trainer.save_model(str(args.output_dir))
    tokenizer.save_pretrained(str(args.output_dir))
    manifest = {"domain":"public-exams-br","method":"sft-lora","base_model":args.model_id,
                "train_examples":len(data["train"]),"validation_examples":len(data["validation"]),"exam_groups":training_manifest["distinct_exam_groups"],
                "dataset_manifest_sha256":__import__("hashlib").sha256((args.data_dir / "sft-manifest.json").read_bytes()).hexdigest(),
                "adapter_only":True,"max_length":args.max_length,"epochs":args.epochs}
    (args.output_dir / "radar-ai-adapter-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
