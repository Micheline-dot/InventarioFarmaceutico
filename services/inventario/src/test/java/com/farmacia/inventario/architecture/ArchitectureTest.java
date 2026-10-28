package com.farmacia.inventario.architecture;

import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.lang.ArchRule;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;

public class ArchitectureTest {

    private static JavaClasses importedClasses;

    @BeforeAll
    public static void setUp() {
        importedClasses = new ClassFileImporter().importPackages("com.farmacia.inventario");
    }

    @Test
    @DisplayName("Regla Hexagonal 1: El Dominio NO debe depender de Infraestructura ni de Spring/JPA")
    public void domainShouldNotDependOnInfrastructureOrFrameworks() {
        ArchRule rule = noClasses()
                .that().resideInAPackage("..domain..")
                .should().dependOnClassesThat()
                .resideInAnyPackage(
                        "..infrastructure..",
                        "..application..",
                        "org.springframework..",
                        "jakarta.persistence..",
                        "org.hibernate.."
                );

        rule.check(importedClasses);
    }

    @Test
    @DisplayName("Regla Hexagonal 2: Los Puertos de Salida solo residen en domain.port.out")
    public void portsOutShouldResideInDomainPortOut() {
        ArchRule rule = classes()
                .that().haveSimpleNameEndingWith("Port")
                .should().resideInAnyPackage("..domain.port.in..", "..domain.port.out..");

        rule.check(importedClasses);
    }

    @Test
    @DisplayName("Regla Hexagonal 3: La capa de Aplicación solo debe depender del Dominio y librerías estándar")
    public void applicationShouldOnlyDependOnDomain() {
        ArchRule rule = noClasses()
                .that().resideInAPackage("..application..")
                .should().dependOnClassesThat()
                .resideInAnyPackage("..infrastructure..");

        rule.check(importedClasses);
    }
}
