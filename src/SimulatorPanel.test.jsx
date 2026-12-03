import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SimulatorPanel from "./SimulatorPanel.jsx";
import { clearActiveSimulation, saveActiveSimulation } from "./lib/simulator-progress.js";

afterEach(() => {
  cleanup();
  clearActiveSimulation(null);
  localStorage.clear();
});

function generatedBank() {
  return Array.from({length:20},(_,index)=>({
    id:"generated-"+(index+1),databaseId:1000+index,origin:"generated",
    discipline:"Direito Constitucional",topic:"Princípios fundamentais",difficulty:"Intermediária",
    board:"EditalRadar",prompt:"Enunciado da questão "+(index+1),
    options:[["A. Alternativa A","a"],["B. Alternativa B","b"],["C. Alternativa C","c"],["D. Alternativa D","d"]]
  }));
}

describe("simulados com questões adicionais do banco",()=>{
  it("corrige questões armazenadas usando a função segura do Supabase",async()=>{
    const questions=generatedBank();
    const authClient={rpc:vi.fn(async(name,args)=>{
      if(name==="begin_study_question_answer_attempts"){
        return {data:{attempts:args.p_question_ids.map((id,index)=>({
          question_id:id,
          attempt_id:"00000000-0000-4000-8000-"+String(index+1).padStart(12,"0")
        }))},error:null};
      }
      return {data:{correct:args.p_selected_answer==="b",explanation:"Fundamentação recuperada com segurança."},error:null};
    })};
    const onComplete=vi.fn();
    render(<SimulatorPanel questionBank={questions} authClient={authClient} userId="user-1" onComplete={onComplete}/>);

    fireEvent.click(screen.getByRole("button",{name:"Iniciar simulado"}));
    await screen.findByRole("button",{name:"B. Alternativa B"});
    fireEvent.click(screen.getByRole("button",{name:"B. Alternativa B"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar e corrigir"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar mesmo assim"}));

    await screen.findByText("1 de 20 acertos");
    await waitFor(()=>expect(onComplete).toHaveBeenCalledTimes(1));
    const summary=onComplete.mock.calls[0][0];
    expect(summary.correct).toBe(1);
    expect(summary.total).toBe(20);
    expect(summary.review.some(item=>item.selected==="b"&&item.correct)).toBe(true);
    expect(authClient.rpc).toHaveBeenCalledWith("begin_study_question_answer_attempts",expect.objectContaining({
      p_question_ids:expect.arrayContaining([expect.any(Number)])
    }));
    expect(authClient.rpc).toHaveBeenCalledWith("check_study_question_answer",expect.objectContaining({
      p_selected_answer:"b",
      p_attempt_id:expect.any(String)
    }));
  });

  it("recupera tentativas para um simulado salvo antes da proteção do servidor",async()=>{
    const questions=generatedBank();
    const authClient={rpc:vi.fn(async(name,args)=>{
      if(name==="begin_study_question_answer_attempts"){
        return {data:{attempts:args.p_question_ids.map((id,index)=>({
          question_id:id,
          attempt_id:"00000000-0000-4000-8000-"+String(index+1).padStart(12,"0")
        }))},error:null};
      }
      return {data:{correct:args.p_selected_answer==="b",explanation:"Tentativa recuperada com segurança."},error:null};
    })};
    const userId="user-legacy-simulation";
    const startedAt=new Date(Date.now()-60_000).toISOString();
    const deadlineAt=new Date(Date.now()+30*60_000).toISOString();
    saveActiveSimulation(userId,{
      id:"sim-legacy-saved",
      questions,
      answers:{},
      currentIndex:0,
      startedAt,
      deadlineAt,
      durationMinutes:40,
      finished:false
    });

    const onComplete=vi.fn();
    render(<SimulatorPanel questionBank={questions} authClient={authClient} userId={userId} onComplete={onComplete}/>);

    await waitFor(()=>expect(authClient.rpc).toHaveBeenCalledWith(
      "begin_study_question_answer_attempts",
      {p_question_ids:questions.map(question=>question.databaseId)}
    ));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Finalizar e corrigir"})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"B. Alternativa B"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar e corrigir"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar mesmo assim"}));

    await screen.findByText("1 de 20 acertos");
    expect(authClient.rpc).toHaveBeenCalledWith("check_study_question_answer",expect.objectContaining({
      p_question_id:questions[0].databaseId,
      p_selected_answer:"b",
      p_attempt_id:"00000000-0000-4000-8000-000000000001"
    }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("renova uma tentativa expirada automaticamente antes de corrigir",async()=>{
    const questions=generatedBank();
    let beginCalls=0;
    let checkCalls=0;
    const initialAttempt="00000000-0000-4000-8000-000000000001";
    const renewedAttempt="00000000-0000-4000-8000-000000000099";
    const authClient={rpc:vi.fn(async(name,args)=>{
      if(name==="begin_study_question_answer_attempts"){
        beginCalls++;
        if(beginCalls===1){
          return {data:{attempts:args.p_question_ids.map((id,index)=>({
            question_id:id,
            attempt_id:"00000000-0000-4000-8000-"+String(index+1).padStart(12,"0")
          }))},error:null};
        }
        return {data:{attempts:[{question_id:args.p_question_ids[0],attempt_id:renewedAttempt}]},error:null};
      }
      checkCalls++;
      if(checkCalls===1)return {data:null,error:{code:"P0001",message:"Tentativa expirada sem uso."}};
      return {data:{correct:true,explanation:"Tentativa renovada com segurança."},error:null};
    })};
    const onComplete=vi.fn();
    render(<SimulatorPanel questionBank={questions} authClient={authClient} userId="user-expired-attempt" onComplete={onComplete}/>);

    fireEvent.click(screen.getByRole("button",{name:"Iniciar simulado"}));
    await screen.findByRole("button",{name:"B. Alternativa B"});
    fireEvent.click(screen.getByRole("button",{name:"B. Alternativa B"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar e corrigir"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar mesmo assim"}));

    await screen.findByText("1 de 20 acertos");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(beginCalls).toBe(2);
    expect(checkCalls).toBe(2);
    const checkCallsWithArgs=authClient.rpc.mock.calls.filter(([name])=>name==="check_study_question_answer");
    expect(checkCallsWithArgs[0][1].p_attempt_id).toBe(initialAttempt);
    expect(checkCallsWithArgs[1][1].p_attempt_id).toBe(renewedAttempt);
  });

  it("não inicia o simulado quando o servidor não emite as tentativas",async()=>{
    const questions=generatedBank();
    const authClient={rpc:vi.fn(async()=>({data:null,error:{message:"Tentativa indisponível"}}))};
    render(<SimulatorPanel questionBank={questions} authClient={authClient} userId="user-3"/>);

    fireEvent.click(screen.getByRole("button",{name:"Iniciar simulado"}));

    expect(await screen.findByRole("alert")).toHaveTextContent("Tentativa indisponível");
    expect(screen.queryByText("1 de 20 respondidas")).not.toBeInTheDocument();
    expect(authClient.rpc).toHaveBeenCalledTimes(1);
    expect(authClient.rpc).toHaveBeenCalledWith("begin_study_question_answer_attempts",expect.any(Object));
  });

  it("mantém a prova aberta e permite tentar novamente se a correção segura falhar",async()=>{
    const questions=generatedBank();
    const authClient={rpc:vi.fn(async(name,args)=>{
      if(name==="begin_study_question_answer_attempts"){
        return {data:{attempts:args.p_question_ids.map((id,index)=>({
          question_id:id,
          attempt_id:"00000000-0000-4000-8000-"+String(index+1).padStart(12,"0")
        }))},error:null};
      }
      return {data:null,error:{message:"Falha de conexão"}};
    })};
    render(<SimulatorPanel questionBank={questions} authClient={authClient} userId="user-2"/>);

    fireEvent.click(screen.getByRole("button",{name:"Iniciar simulado"}));
    await screen.findByRole("button",{name:"B. Alternativa B"});
    fireEvent.click(screen.getByRole("button",{name:"B. Alternativa B"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar e corrigir"}));
    fireEvent.click(screen.getByRole("button",{name:"Finalizar mesmo assim"}));

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível corrigir o simulado. Confira sua conexão e tente novamente.");
    expect(screen.getByRole("button",{name:"Tentar corrigir novamente"})).toBeInTheDocument();
  });
});
