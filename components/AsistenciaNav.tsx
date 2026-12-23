"use client";

import { useRouter } from "next/navigation";
import { NavLink } from "./ui";
import { employeeAuth } from "@/lib/storage";

export function AsistenciaNav({ showShipment }: { showShipment: boolean }) {
  const router = useRouter();

  function logout() {
    employeeAuth.clear();
    router.replace("/asistencia/login");
  }

  return (
    <div className="grid w-full grid-cols-2 gap-2">
      {showShipment ? <NavLink href="/asistencia/viajes">Registrar Viajes</NavLink> : null}
      <NavLink
        href="/asistencia/gestion"
        className="border-green-200! bg-green-600! text-white! hover:bg-green-700!"
      >
        Gestión
      </NavLink>
      <NavLink href="/asistencia/asistencias">Ver Asistencias</NavLink>
      <NavLink href="/asistencia/vacaciones">Vacaciones</NavLink>
      {/* Sin «Registrar Viajes» queda un hueco junto a Vacaciones: ahí va Reuniones */}
      <NavLink href="/asistencia/reuniones" className={showShipment ? "col-span-2" : ""}>
        Reuniones
      </NavLink>
      <button
        onClick={logout}
        className="col-span-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-center text-sm font-medium text-red-600 shadow-sm hover:bg-red-50"
      >
        Cerrar sesión
      </button>
    </div>
  );
}
