from tempfile import TemporaryDirectory

from sqlalchemy import create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker


class DemoBase(DeclarativeBase):
	pass


class DemoDeviceRow(DemoBase):
	__tablename__ = "demo_devices"

	device_id: Mapped[str] = mapped_column(primary_key=True)
	name: Mapped[str] = mapped_column(nullable=False)
	device_type: Mapped[str] = mapped_column(nullable=False)
	ip_address: Mapped[str] = mapped_column(nullable=False)
	status: Mapped[str] = mapped_column(nullable=False)


def main() -> None:
	with TemporaryDirectory(prefix="netpulse-crud-") as directory:
		engine = create_engine(
			f"sqlite:///{directory}/crud-demo.db",
			connect_args={"check_same_thread": False},
		)
		DemoBase.metadata.create_all(bind=engine)
		SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

		with SessionLocal() as session:
			device = DemoDeviceRow(
				device_id="demo-router-01",
				name="Demo router",
				device_type="router",
				ip_address="198.51.100.20",
				status="online",
			)
			session.add(device)
			session.commit()
			print("Create: inserted demo-router-01")

			created = session.scalar(
				select(DemoDeviceRow).where(DemoDeviceRow.device_id == "demo-router-01")
			)
			print(f"Read: found {created.device_id}, status={created.status}")

			created.status = "offline"
			session.commit()
			print("Update: changed demo-router-01 status to offline")

			session.delete(created)
			session.commit()
			print("Delete: removed demo-router-01 from the temporary database")

		remaining = session.scalar(
			select(DemoDeviceRow).where(DemoDeviceRow.device_id == "demo-router-01")
		)
		print("Verify: sample device remains" if remaining else "Verify: sample device not found")


if __name__ == "__main__":
	main()
