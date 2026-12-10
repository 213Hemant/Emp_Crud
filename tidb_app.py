import os
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Optional, List
from dotenv import load_dotenv
import mysql.connector
from openai import AsyncOpenAI

# Load variables from .env file
load_dotenv(override=True)

app = FastAPI(title="Intelligent Employee Management API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
FRONTEND_FILE = os.path.join(BASE_DIR, "index.html")

app.mount("/static", StaticFiles(directory=BASE_DIR), name="static")

# ---------------------------
# LLM CLIENT INITIALIZATION
# ---------------------------
API_KEY = os.getenv("GENAI_API_KEY")
BASE_URL = os.getenv("GENAI_BASE_URL")
MODEL = os.getenv("GENAI_MODEL", "amazon.nova-lite-v1:0")

ai_client = AsyncOpenAI(
    api_key=API_KEY,
    base_url=BASE_URL
)

# ---------------------------
# TIDB DATABASE CONNECTION
# ---------------------------
def get_connection():
    db_config = {
        "host": os.getenv("TIDB_HOST"),
        "port": int(os.getenv("TIDB_PORT", 4000)),
        "user": os.getenv("TIDB_USER"),
        "password": os.getenv("TIDB_PASSWORD"),
        "database": os.getenv("TIDB_DATABASE", "employee_db"),
        "use_pure": True,
        "ssl_verify_cert": True,
        "ssl_verify_identity": True,
    }

    ca_path = os.getenv("TIDB_CA_PATH")
    if ca_path:
        db_config["ssl_ca"] = ca_path

    return mysql.connector.connect(**db_config)


# ---------------------------
# PYDANTIC MODELS
# ---------------------------
class EmployeeCreate(BaseModel):
    emp_id: int
    first_name: str
    last_name: str
    email: str
    department: Optional[str] = None
    salary: float


class EmployeeUpdate(BaseModel):
    first_name: str
    last_name: str
    email: str
    department: Optional[str] = None
    salary: float


class SalaryPatch(BaseModel):
    salary: float


# New schema for Chat Integration
class ChatRequest(BaseModel):
    message: str = Field(..., description="The user query or question for the AI assistant")


# =====================================================
# FRONTEND ROUTE
# =====================================================
@app.get("/")
def serve_frontend():
    if not os.path.exists(FRONTEND_FILE):
        raise HTTPException(
            status_code=404,
            detail="employee_management_frontend.html not found in the same folder as main.py"
        )
    return FileResponse(FRONTEND_FILE)


# =====================================================
# INTELLIGENT AI BOT ENDPOINT
# =====================================================
@app.post("/chat")
async def chat_with_assistant(request: ChatRequest):
    try:
        # Fetch fresh data from TiDB to feed context to the AI
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT emp_id, first_name, last_name, email, department, salary FROM employees")
        all_employees = cursor.fetchall()
        cursor.close()
        conn.close()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Database connectivity failed: {str(e)}")

    # System instruction guiding the AI how to behave and presenting the contextual live data
    system_prompt = (
        "You are an intelligent HR Analytics assistant for the company. "
        "You have access to live employee data provided below. "
        "Use this data to answer metrics, summaries, statistics or specific questions clearly and concisely. "
        "If the user asks questions unrelated to the data or common human knowledge, guide them back to company statistics.\n\n"
        f"CURRENT LIVE EMPLOYEE DATABASE:\n{str(all_employees)}"
    )

    try:
        response = await ai_client.chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": request.message}
            ],
            temperature=0.2
        )
        return {"response": response.choices[0].message.content}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI Engine Error: {str(e)}")


# =====================================================
# 6 BASIC CRUD ENDPOINTS
# =====================================================

# 1. GET ALL EMPLOYEES
@app.get("/employees")
def get_all_employees():
    conn = get_connection()
    cursor = conn.cursor(dictionary=True)
    cursor.execute("SELECT * FROM employees")
    rows = cursor.fetchall()
    cursor.close()
    conn.close()
    return rows


# 2. GET SINGLE EMPLOYEE BY ID
@app.get("/employees/{emp_id}")
def get_employee(emp_id: int):
    conn = get_connection()
    cursor = conn.cursor(dictionary=True)
    cursor.execute("SELECT * FROM employees WHERE emp_id = %s", (emp_id,))
    row = cursor.fetchone()
    cursor.close()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Employee not found")
    return row


# 3. CREATE NEW EMPLOYEE (POST)
@app.post("/employees")
def add_employee(employee: EmployeeCreate):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO employees (emp_id, first_name, last_name, email, department, salary)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (
                employee.emp_id,
                employee.first_name,
                employee.last_name,
                employee.email,
                employee.department,
                employee.salary,
            )
        )
        conn.commit()
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Database error: {err.msg}")
    finally:
        cursor.close()
        conn.close()

    return {
        "message": "Employee added successfully",
        "emp_id": employee.emp_id
    }


# 4. FULL UPDATE EMPLOYEE (PUT)
@app.put("/employees/{emp_id}")
def update_employee(emp_id: int, employee: EmployeeUpdate):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            UPDATE employees
            SET first_name = %s, last_name = %s, email = %s, department = %s, salary = %s
            WHERE emp_id = %s
            """,
            (
                employee.first_name,
                employee.last_name,
                employee.email,
                employee.department,
                employee.salary,
                emp_id,
            )
        )
        conn.commit()
        updated = cursor.rowcount
    except mysql.connector.Error as err:
        conn.rollback()
        raise HTTPException(status_code=400, detail=f"Database error: {err.msg}")
    finally:
        cursor.close()
        conn.close()

    if updated == 0:
        raise HTTPException(status_code=404, detail="Employee not found")

    return {"message": "Employee updated successfully"}


# 5. PARTIAL UPDATE / SALARY ONLY (PATCH)
@app.patch("/employees/{emp_id}/salary")
def update_salary(emp_id: int, request: SalaryPatch):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        "UPDATE employees SET salary = %s WHERE emp_id = %s",
        (request.salary, emp_id)
    )
    conn.commit()
    updated = cursor.rowcount
    cursor.close()
    conn.close()

    if updated == 0:
        raise HTTPException(status_code=404, detail="Employee not found")

    return {"message": "Salary updated successfully"}


# 6. DELETE EMPLOYEE (DELETE)
@app.delete("/employees/{emp_id}")
def delete_employee(emp_id: int):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM employees WHERE emp_id = %s", (emp_id,))
    conn.commit()
    deleted = cursor.rowcount
    cursor.close()
    conn.close()

    if deleted == 0:
        raise HTTPException(status_code=404, detail="Employee not found")

    return {"message": "Employee deleted successfully"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
