"""Generate a blinded human-review file from the held-out test split."""
import argparse, json
from pathlib import Path
import torch
from peft import PeftModel
from transformers import AutoModelForCausalLM, AutoTokenizer
from common import MODEL_ID, read_jsonl, file_sha256

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--test-file",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--model-id",default=MODEL_ID)
    parser.add_argument("--adapter",type=Path)
    parser.add_argument("--label",default="candidate")
    parser.add_argument("--max-new-tokens",type=int,default=512)
    args=parser.parse_args()
    rows=read_jsonl(args.test_file)
    if not rows:
        raise SystemExit("Conjunto de teste vazio.")
    if any(row.get("domain")!="public-exams-br" or row.get("dataset_split")!="test" for row in rows):
        raise SystemExit("O arquivo deve conter somente registros test do domínio public-exams-br.")
    if not torch.cuda.is_available():
        print("AVISO: inferência em CPU será mais lenta.")
    tokenizer=AutoTokenizer.from_pretrained(args.model_id,trust_remote_code=False)
    dtype=torch.float16 if torch.cuda.is_available() else torch.float32
    model=AutoModelForCausalLM.from_pretrained(args.model_id,torch_dtype=dtype,
        device_map="auto" if torch.cuda.is_available() else None,trust_remote_code=False)
    if args.adapter:
        model=PeftModel.from_pretrained(model,str(args.adapter))
    model.eval()
    test_set_sha256=file_sha256(args.test_file)
    results=[]
    for row in rows:
        messages=row.get("messages")
        if not isinstance(messages,list) or len(messages)<2 or messages[-1].get("role")!="assistant":
            raise SystemExit(f"Registro de teste inválido: {row.get('id')}")
        prompt=tokenizer.apply_chat_template(messages[:-1],tokenize=False,add_generation_prompt=True)
        inputs=tokenizer(prompt,return_tensors="pt")
        inputs={key:value.to(model.device) for key,value in inputs.items()}
        with torch.inference_mode():
            generated=model.generate(**inputs,max_new_tokens=args.max_new_tokens,do_sample=False,
                pad_token_id=tokenizer.eos_token_id)
        completion=generated[0][inputs["input_ids"].shape[1]:]
        answer=tokenizer.decode(completion,skip_special_tokens=True).strip()
        results.append({
            "id":row.get("id"),"label":args.label,"domain":row["domain"],
            "test_set_sha256":test_set_sha256,
            "exam_context":row.get("exam_context"),"task":row.get("task"),
            "prompt_messages":messages[:-1],"reference_answer":messages[-1]["content"],
            "candidate_answer":answer,"rubric":row.get("rubric",[]),"references":row.get("references",[]),
            "exam_group_key":row.get("exam_group_key"),"metadata":row.get("metadata",{})
        })
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with args.output.open("w",encoding="utf-8") as handle:
        for result in results:
            handle.write(json.dumps(result,ensure_ascii=False)+"\n")
    print(json.dumps({"domain":"public-exams-br","label":args.label,
        "test_set_sha256":test_set_sha256,"sample_count":len(results),
        "review_queue":str(args.output),"human_review_required":True},ensure_ascii=False,indent=2))

if __name__=="__main__":
    main()
