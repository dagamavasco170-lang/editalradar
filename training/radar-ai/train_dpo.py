"""Preference alignment with human-reviewed chosen/rejected answer pairs."""
import argparse, json
from pathlib import Path
import torch
from datasets import load_dataset
from peft import LoraConfig, PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer
from trl import DPOConfig, DPOTrainer
from common import MODEL_ID

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--base-model", default=MODEL_ID)
    parser.add_argument("--sft-adapter", type=Path)
    parser.add_argument("--epochs", type=float, default=1.0)
    parser.add_argument("--max-length", type=int, default=2048)
    args = parser.parse_args()
    train_file, validation_file = args.data_dir / "dpo-train.jsonl", args.data_dir / "dpo-validation.jsonl"
    if not train_file.exists() or not validation_file.exists() or not train_file.stat().st_size or not validation_file.stat().st_size:
        raise SystemExit("DPO exige pares train e validation não vazios.")
    data = load_dataset("json", data_files={"train":str(train_file),"validation":str(validation_file)})
    if len(data["train"]) < 2 or len(data["validation"]) < 1:
        raise SystemExit("DPO exige no mínimo 2 pares de treino e 1 de validação.")
    if not torch.cuda.is_available():
        print("AVISO: GPU não detectada; treinamento em CPU pode ser muito lento.")
    tokenizer = AutoTokenizer.from_pretrained(args.base_model, trust_remote_code=False)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "left"
    dtype = torch.float16 if torch.cuda.is_available() else torch.float32
    model = AutoModelForCausalLM.from_pretrained(args.base_model, torch_dtype=dtype,
             device_map="auto" if torch.cuda.is_available() else None, trust_remote_code=False)
    model.config.use_cache = False
    peft = None
    if args.sft_adapter:
        model = PeftModel.from_pretrained(model, str(args.sft_adapter), is_trainable=True)
    else:
        peft = LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05, bias="none", task_type="CAUSAL_LM",
                          target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"])
    config = DPOConfig(
        output_dir=str(args.output_dir), beta=0.1, learning_rate=5e-6,
        num_train_epochs=args.epochs, per_device_train_batch_size=1,
        per_device_eval_batch_size=1, gradient_accumulation_steps=8,
        logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
        max_length=args.max_length, max_prompt_length=min(1024,args.max_length-1),
        gradient_checkpointing=True, fp16=torch.cuda.is_available(), bf16=False,
        report_to="none", save_total_limit=2, seed=42,
    )
    trainer = DPOTrainer(model=model, args=config, train_dataset=data["train"],
                         eval_dataset=data["validation"], processing_class=tokenizer, peft_config=peft)
    trainer.train()
    trainer.save_model(str(args.output_dir))
    tokenizer.save_pretrained(str(args.output_dir))
    manifest = {"domain":"public-exams-br","method":"dpo-lora","base_model":args.base_model,
                "sft_adapter":str(args.sft_adapter) if args.sft_adapter else None,
                "train_pairs":len(data["train"]),"validation_pairs":len(data["validation"]),
                "adapter_only":True,"max_length":args.max_length,"epochs":args.epochs}
    (args.output_dir / "radar-ai-dpo-manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(manifest, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    main()
